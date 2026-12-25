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
