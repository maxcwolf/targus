import { z } from 'zod';

// The page's Content-Security-Policy forbids eval (public/_headers). Zod compiles its parsers with
// it where it can and finds out by trying, which the browser reports as a violation; this tells it
// not to try. main.tsx imports it before anything that parses.
z.config({ jitless: true });
