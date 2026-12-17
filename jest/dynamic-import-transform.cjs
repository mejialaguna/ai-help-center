// PGlite's CommonJS build loads Node built-ins (fs, zlib, ...) with
// `import("fs")`. Jest runs CommonJS without the experimental ESM flag, where
// import() fails, so this rewrites each one to require(). It only touches
// string-literal imports, and only in the files jest.config.mjs routes here.
//
// The file declares its own `var require` in some functions, which would
// shadow the module's require, so the rewrite calls a copy saved at the top.
module.exports = {
  process(source) {
    const code = source.replace(
      /\bimport\((["'][^"']+["'])\)/g,
      'Promise.resolve().then(() => __moduleRequire($1))',
    );
    return { code: `const __moduleRequire = require;\n${code}` };
  },
};
