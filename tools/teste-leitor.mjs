// Testes da conferência dos códigos de barras. Uso: node tools/teste-leitor.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const fonte = readFileSync(new URL("../js/leitor.js", import.meta.url), "utf8");
const L = await import("data:text/javascript;base64," + Buffer.from(fonte).toString("base64"));
for (const ok of ["7891000100103", "7896004703398", "4006381333931", "96385074", "17891000100100"]) assert.ok(L.codigoValido(ok), ok);
for (const ruim of ["7891000100104", "789100010010", "123", "", "abc", "96385075"]) assert.ok(!L.codigoValido(ruim), ruim);
assert.equal(L.normalizarCodigo(" 789.1000-10010 3 "), "7891000100103");
assert.equal(L.normalizarCodigo("036000291452"), "0036000291452"); // UPC de 12 dígitos
assert.ok(L.codigoValido(L.normalizarCodigo("036000291452")));
console.log("ok: todos os testes do leitor");
