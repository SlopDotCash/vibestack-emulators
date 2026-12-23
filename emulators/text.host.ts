/** @throws {never} */
export const jsonText = (value: unknown): string => JSON.stringify(value);
/** @throws {never} */
export const uriText = (value: string): string => encodeURIComponent(value);
/** @throws {never} */
export const fixedText = (value: number, digits: number): string => value.toFixed(digits);
/** @throws {never} */
export const repeatText = (value: string, count: number): string => value.repeat(count);
/** @throws {never} */
export const callSync = <A, B>(run: (input: A) => B, input: A): B => run(input);
