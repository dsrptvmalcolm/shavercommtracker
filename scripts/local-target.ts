// Guard for scripts/seed-test-db.ts: both addresses must be on this computer. Returns why not, or null.
// The reason never repeats an address, since the database one holds a password.
const LOCAL_HOSTS = ["127.0.0.1", "localhost"];

const TARGETS = [
  // `params`: query settings allowed. pg lets `?host=` override the host in the address, so refuse the rest.
  { name: "NEXT_PUBLIC_SUPABASE_URL", protocols: ["http:", "https:"], params: [] as string[] },
  { name: "POSTGRES_URL_NON_POOLING", protocols: ["postgres:", "postgresql:"], params: ["sslmode"] },
];

export const localTargetError = (env: Record<string, string | undefined>): string | null => {
  for (const { name, protocols, params } of TARGETS) {
    const url = URL.parse(env[name] ?? "");
    const local =
      url !== null &&
      protocols.includes(url.protocol) &&
      LOCAL_HOSTS.includes(url.hostname) &&
      [...url.searchParams.keys()].every((k) => params.includes(k));
    if (!local) return `${name} must be set to a plain 127.0.0.1 or localhost address`;
  }
  return null;
};
