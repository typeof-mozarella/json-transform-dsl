import type { Builtin } from '../values.js';
import { ARRAY_BUILTINS } from './arrays.js';
import { DATE_BUILTINS } from './dates.js';
import { NUMBER_BUILTINS } from './numbers.js';
import { OBJECT_BUILTINS } from './objects.js';
import { STRING_BUILTINS } from './strings.js';

export const BUILTINS: ReadonlyMap<string, Builtin> = new Map(
  [
    ...ARRAY_BUILTINS,
    ...STRING_BUILTINS,
    ...NUMBER_BUILTINS,
    ...OBJECT_BUILTINS,
    ...DATE_BUILTINS,
  ].map((b) => [b.name, b]),
);
