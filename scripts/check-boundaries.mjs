import { readdirSync, readFileSync } from "node:fs";
import { isBuiltin } from "node:module";
import { dirname, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = fileURLToPath(new URL("..", import.meta.url));
const prohibited = new Set([
  "window",
  "document",
  "navigator",
  "location",
  "localStorage",
  "sessionStorage",
  "indexedDB",
  "fetch",
  "XMLHttpRequest",
  "WebSocket",
  "BroadcastChannel",
  "Worker",
  "MessageChannel",
  "requestAnimationFrame",
  "cancelAnimationFrame",
  "setTimeout",
  "setInterval",
  "clearTimeout",
  "clearInterval",
  "Date",
  "performance",
  "crypto",
  "process",
  "Buffer",
  "require",
  "eval",
  "Function",
  "global",
  "globalThis",
  "console",
  "Deno",
  "Bun",
]);
export function boundaryErrors(source, file = "packages/core/src/probe.ts") {
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS),
    errors = [];
  function visit(node) {
    if (
      ts.isIdentifier(node) &&
      node.text === "Math" &&
      !(ts.isPropertyAccessExpression(node.parent) && node.parent.expression === node)
    )
      errors.push(`${file}: Math alias/computed access`);
    if (
      ts.isIdentifier(node) &&
      !file.startsWith("packages/browser/") &&
      prohibited.has(node.text) &&
      !(
        node.parent.name === node &&
        (ts.isPropertySignature(node.parent) ||
          ts.isPropertyAssignment(node.parent) ||
          ts.isMethodDeclaration(node.parent) ||
          ts.isPropertyAccessExpression(node.parent))
      )
    )
      errors.push(`${file}: forbidden ambient ${node.text}`);
    if (
      ts.isPropertyAccessExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "Math" &&
      node.name.text === "random"
    )
      errors.push(`${file}: implicit Math.random`);
    if (
      ts.isElementAccessExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "Math"
    )
      errors.push(`${file}: dynamic Math access`);
    if (
      ts.isImportDeclaration(node) ||
      ts.isExportDeclaration(node) ||
      ts.isExternalModuleReference(node) ||
      ts.isImportTypeNode(node)
    ) {
      const module = ts.isExternalModuleReference(node)
        ? node.expression
        : ts.isImportTypeNode(node)
          ? ts.isLiteralTypeNode(node.argument)
            ? node.argument.literal
            : undefined
          : node.moduleSpecifier;
      if (module && ts.isStringLiteral(module)) {
        const target = module.text;
        if (file.startsWith("packages/core/") && !/^\.\.?\//.test(target))
          errors.push(`${file}: core external import ${target}`);
        if (target.startsWith(".")) {
          const resolved = relative(root, resolve(root, dirname(file), target))
            .split(sep)
            .join("/");
          if (
            file.startsWith("packages/project/") &&
            !resolved.startsWith("packages/project/src/") &&
            !resolved.startsWith("packages/core/src/")
          )
            errors.push(`${file}: project relative dependency escape ${target}`);
          if (file.startsWith("packages/core/") && !resolved.startsWith("packages/core/src/"))
            errors.push(`${file}: core escape ${target}`);
          if (
            file.startsWith("packages/browser/") &&
            !resolved.startsWith("packages/browser/src/") &&
            !resolved.startsWith("packages/core/src/")
          )
            errors.push(`${file}: browser relative dependency escape ${target}`);
        }
        if (
          file.startsWith("packages/browser/") &&
          (isBuiltin(target) || ["@simpresentary/tools", "@simpresentary/project"].includes(target))
        )
          errors.push(`${file}: browser host/dependency escape ${target}`);
        if (
          file.startsWith("packages/project/") &&
          target.startsWith("@simpresentary/") &&
          target !== "@simpresentary/core"
        )
          errors.push(`${file}: project dependency ${target}`);
      }
    }
    if (
      ts.isVariableDeclaration(node) &&
      ts.isObjectBindingPattern(node.name) &&
      node.initializer &&
      ts.isIdentifier(node.initializer) &&
      node.initializer.text === "Math"
    )
      errors.push(`${file}: destructured Math access`);
    if (
      (ts.isPropertyAccessExpression(node) && node.name.text === "constructor") ||
      (ts.isElementAccessExpression(node) &&
        ts.isStringLiteral(node.argumentExpression) &&
        node.argumentExpression.text === "constructor")
    )
      errors.push(`${file}: constructor-based dynamic code access`);
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword)
      errors.push(`${file}: dynamic import`);
    ts.forEachChild(node, visit);
  }
  visit(ast);
  return errors;
}
function walk(path) {
  return readdirSync(resolve(root, path), { withFileTypes: true }).flatMap((x) =>
    x.isDirectory() ? walk(`${path}/${x.name}`) : [`${path}/${x.name}`],
  );
}
export function check() {
  const files = ["packages/core/src", "packages/project/src", "packages/browser/src"]
    .flatMap(walk)
    .filter((x) => x.endsWith(".ts"));
  return files.flatMap((file) => boundaryErrors(readFileSync(resolve(root, file), "utf8"), file));
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const errors = check();
  if (errors.length) {
    console.error(errors.join("\n"));
    process.exitCode = 1;
  } else console.log("Host/依存境界: AST検査成功 (Core外部importなし、禁止ambientなし)");
}
