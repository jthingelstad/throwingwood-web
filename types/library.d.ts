// Object.values and Object.entries of something not described yet give `any`, not the
// library's `unknown`; of a described object, its own values' type.
type ValuesOf<T> = 0 extends 1 & T
  ? any
  : T extends readonly (infer U)[]
    ? U
    : [keyof T] extends [never]
      ? any
      : T[keyof T];
interface ObjectConstructor {
  values<T extends object>(o: T): ValuesOf<T>[];
  entries<T extends object>(o: T): [string, ValuesOf<T>][];
}

// `LIST.includes(x)` is how a value from outside is checked, so it takes anything.
interface Array<T> {
  includes(searchElement: any, fromIndex?: number): boolean;
}
interface ReadonlyArray<T> {
  includes(searchElement: any, fromIndex?: number): boolean;
}

// A number once these say so: `Number.isFinite(row?.at) && row.at > 0` needs no second
// look at `row`.
interface NumberConstructor {
  isFinite(number: unknown): number is number;
  isInteger(number: unknown): number is number;
  isSafeInteger(number: unknown): number is number;
}
