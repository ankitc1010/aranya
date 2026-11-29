export interface Rule { readonly glob: string; readonly owner: string }
export const rules: readonly Rule[];
export function globToRegExp(glob: string): RegExp;
export function ruleOf(file: string): { readonly glob: string; readonly owner: string; readonly index: number };
export function changedFiles(base: string): string[];
