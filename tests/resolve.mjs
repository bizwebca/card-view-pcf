// The bundler resolves imports without an extension. Node's test runner needs them spelled out.
import { registerHooks } from "node:module";

registerHooks({
  resolve: (specifier, context, next) =>
    next(specifier.startsWith(".") && !/\.\w+$/.test(specifier) ? `${specifier}.ts` : specifier, context),
});
