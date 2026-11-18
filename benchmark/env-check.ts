// Checks a provider/harness's declared envKeys against process.env, used to skip cleanly on missing config.
export function missingEnvKeys(keys: string[], env: NodeJS.ProcessEnv = process.env): string[] {
  return keys.filter((key) => !env[key]);
}
