type Validate<Search> = (search: Record<string, unknown>) => Search;

/**
 * A route's `validateSearch` that takes the values `validate` drops out of its own `params`. The router
 * lays the answer over the address, so one that is only missing from it would still reach the page.
 */
export function knownSearch<Search extends object>(
  params: readonly (keyof Search & string)[],
  validate: Validate<Search>,
): Validate<Search> {
  const none = Object.fromEntries(params.map((param) => [param, undefined]));
  return (search) => ({ ...none, ...validate(search) });
}
