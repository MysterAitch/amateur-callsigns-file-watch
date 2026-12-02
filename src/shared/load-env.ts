import * as fs from 'fs';
import * as path from 'path';
import * as dotenv from 'dotenv';

// The project's single point of .env loading. Importing this module loads the
// environment once (Node caches the module, so repeated imports do not reload),
// keeping the dotenv configuration in one place rather than repeated at every
// entry point.
//
// This parses and populates rather than calling dotenv.config(), because
// config() reads dotenv's own option variables from the process environment
// (and, across versions, from the .env file itself): a stray DOTENV_PATH or
// DOTENV_OVERRIDE would silently change WHICH file loads or whether existing
// values are replaced, and no option can switch that off. parse() and
// populate() consult only their arguments, so the loading rules below hold
// whatever the host's environment contains:
//   - the file is .env in the current working directory, read as UTF-8;
//   - a missing or unreadable file loads nothing and is not an error (every
//     variable is optional at runtime);
//   - a variable already present in the environment is never replaced;
//   - nothing is printed, so no random promotional tip line reaches build, test
//     or run output.
const envPath = path.resolve(process.cwd(), '.env');

let text: string | undefined;
try {
  text = fs.readFileSync(envPath, 'utf8');
} catch {
  text = undefined;
}

if (text !== undefined) {
  dotenv.populate(process.env, dotenv.parse(text), { override: false, debug: false });
}
