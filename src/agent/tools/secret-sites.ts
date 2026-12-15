/**
 * The sites a secret may be typed on without asking: the ones given for it (`secretSites`), else the run's home
 * site (the environment's base URL, or the start page). A page anywhere else may have talked the model into it.
 */
export function secretSites(
  own: Readonly<Record<string, readonly string[]>> | undefined,
  home: string | undefined,
): (name: string) => readonly string[] {
  const byName = new Map(
    Object.entries(own ?? {}).map(([name, sites]) => [
      name,
      sites.map((site) => new URL(site).origin),
    ]),
  );
  const fallback = home && URL.canParse(home) ? [new URL(home).origin] : [];
  return (name) => byName.get(name) ?? fallback;
}
