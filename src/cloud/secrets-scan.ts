/** A file the scan reads: its path in the project and its text */
export interface SourceFile {
  path: string;
  text: string;
}

// Which secrets a test project reads: the names after `secrets.` or in `secrets["…"]` in its spec files.
// A static scan: comments, the text of other strings and of template literals are not code, and a name that is not the framework's
// (`^[A-Z][A-Z0-9_]*$`, up to 64 characters) is not a secret name. What it cannot see (a name built at run time) it does not report.
const NAME = /^[A-Z][A-Z0-9_]{0,63}$/;
const SPEC_FILE = /\.(?:ts|tsx|js|mjs|cjs|mts|cts)$/;

/** True for a file the scan reads (a name that ends in a script extension) */
export const isScanned = (path: string) => SPEC_FILE.test(path);

/** The text with comments blanked, every plain string replaced by `"#<n>"` (its text in `literals`) and template text by `` `#` `` (its `${…}` code stays) */
function strip(text: string) {
  const literals: string[] = [];
  let out = "";
  const templates: number[] = []; // brace depth at each open `${`
  let depth = 0;
  let i = 0;
  const readTemplate = () => {
    // inside a template literal, from after the backtick or after a closing `}` of an interpolation
    while (i < text.length) {
      const c = text[i];
      if (c === "\\") i += 2;
      else if (c === "`") {
        i += 1;
        out += "`#`";
        return;
      } else if (c === "$" && text[i + 1] === "{") {
        i += 2;
        out += "`#`+(";
        templates.push(depth);
        depth += 1;
        return;
      } else i += 1;
    }
  };
  while (i < text.length) {
    const c = text[i];
    const next = text[i + 1];
    if (c === "/" && next === "/") {
      while (i < text.length && text[i] !== "\n") i += 1;
    } else if (c === "/" && next === "*") {
      const end = text.indexOf("*/", i + 2);
      i = end === -1 ? text.length : end + 2;
      out += " ";
    } else if (c === '"' || c === "'") {
      let j = i + 1;
      let literal = "";
      while (j < text.length && text[j] !== c && text[j] !== "\n") {
        if (text[j] === "\\") j += 1;
        literal += text[j] ?? "";
        j += 1;
      }
      literals.push(literal);
      out += `"#${literals.length - 1}"`;
      i = j + 1;
    } else if (c === "`") {
      i += 1;
      readTemplate();
    } else if (c === "{") {
      depth += 1;
      out += c;
      i += 1;
    } else if (c === "}") {
      depth -= 1;
      i += 1;
      if (templates.length > 0 && templates[templates.length - 1] === depth) {
        templates.pop();
        out += ")";
        readTemplate();
      } else out += c;
    } else {
      out += c;
      i += 1;
    }
  }
  return { code: out, literals };
}

/** The sorted, unique secret names one source text reads */
export function scanSecrets(text: string): string[] {
  const { code, literals } = strip(text);
  const names = new Set<string>();
  for (const m of code.matchAll(
    /(?<![\w$])secrets\s*\??\.\s*([A-Za-z_$][\w$]*)/g,
  ))
    if (NAME.test(m[1]!)) names.add(m[1]!);
  for (const m of code.matchAll(
    /(?<![\w$])secrets\s*(?:\?\.)?\s*\[\s*"#(\d+)"\s*\]/g,
  )) {
    const name = literals[Number(m[1])]!;
    if (NAME.test(name)) names.add(name);
  }
  return [...names].sort();
}

const MAX_NAMES = 200;

/** The sorted, unique names of several sources (the files a snapshot packs), at most 200 as the API takes */
export function scanFiles(sources: string[]): string[] {
  const names = new Set<string>();
  for (const text of sources) for (const n of scanSecrets(text)) names.add(n);
  return [...names].sort().slice(0, MAX_NAMES);
}

/** True for the path of a flow file (`flows/<id>.flow.json`, at the project's root) */
export const isFlowFile = (path: string) =>
  /^flows\/[^/]+\.flow\.json$/.test(path);

/** The test files a flow runs: the file part of the `file::name` id of each test node. A group node's tests are not listed here (see `scanUsage`) */
function flowTestFiles(text: string): string[] {
  let flow: { nodes?: { ref?: { testId?: unknown } }[] } | undefined;
  try {
    flow = JSON.parse(text);
  } catch {
    return [];
  }
  const files = new Set<string>();
  for (const node of Array.isArray(flow?.nodes) ? flow.nodes : []) {
    const id = node?.ref?.testId;
    if (typeof id === "string" && id.includes("::"))
      files.add(id.slice(0, id.indexOf("::")));
  }
  return [...files];
}

/**
 * What the tests read and how widely: `names` (as `scanFiles`) and `counts[NAME] = { files, flows }`. `files` is the number of scanned files that
 * read the name; `flows` is the number of flow files with a test node whose spec file reads it (the node's id is `<file relative to the tests' folder>::<title>`,
 * so a scanned file matches when its path equals or ends with that file). A flow's group node is not followed (a group is defined in the config by a
 * folder or a list: not reliably readable without running it), and neither is a file that a spec imports: those are not counted.
 */
export function scanUsage(
  scanned: SourceFile[],
  flowFiles: SourceFile[] = [],
): {
  names: string[];
  counts: Record<string, { files: number; flows: number }>;
} {
  const readBy = scanned.map((f) => ({
    path: f.path,
    names: scanSecrets(f.text),
  }));
  const names = [...new Set(readBy.flatMap((f) => f.names))]
    .sort()
    .slice(0, MAX_NAMES);
  const counts = Object.fromEntries(
    names.map((n) => [n, { files: 0, flows: 0 }]),
  );
  for (const f of readBy)
    for (const n of f.names) if (counts[n]) counts[n].files += 1;
  for (const flow of flowFiles) {
    const used = new Set<string>();
    for (const file of flowTestFiles(flow.text))
      for (const f of readBy)
        if (f.path === file || f.path.endsWith(`/${file}`))
          for (const n of f.names) used.add(n);
    for (const n of used) if (counts[n]) counts[n].flows += 1;
  }
  return { names, counts };
}
