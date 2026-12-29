import { describe, expect, it } from 'vitest';

import { addImport, maskCode } from './source-text.ts';

describe('maskCode', () => {
  it('blanks comments and strings and keeps every position', () => {
    const text = `const a = 'x]'; // ]\n/* [\n[ */ const b = "\\"[" + \`[\n\`;`;
    const masked = maskCode(text);

    expect(masked).toHaveLength(text.length);
    expect(masked).not.toMatch(/[[\]]/);
    expect(masked.split('\n')).toHaveLength(text.split('\n').length);
  });

  it('does not take an apostrophe in JSX text for a string', () => {
    expect(maskCode("<Text>Don't</Text>\nconst list = [];")).toContain('const list = [];');
  });
});

describe('addImport', () => {
  it('goes after the last import, one over several lines included', () => {
    const text = `// first\nimport a from 'a';\nimport {\n  b,\n} from "b";\n\nconst c = 1;\n`;

    expect(addImport(text, 'x', 'pkg')).toBe(
      `// first\nimport a from 'a';\nimport {\n  b,\n} from "b";\nimport { x } from 'pkg';\n\nconst c = 1;\n`,
    );
  });

  it('is the first line of a file without imports', () => {
    expect(addImport('const c = 1;\n', 'x', 'pkg')).toBe(
      "import { x } from 'pkg';\nconst c = 1;\n",
    );
  });

  it('joins an import of the same package, once', () => {
    const joined = addImport("import { a } from 'pkg';\n", 'x', 'pkg');

    expect(joined).toBe("import { x, a } from 'pkg';\n");
    expect(addImport(joined, 'x', 'pkg')).toBe(joined);
  });
});
