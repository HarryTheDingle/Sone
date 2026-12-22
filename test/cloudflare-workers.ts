// Stands in for the Workers runtime module, which Node doesn't have.
export class DurableObject {
  constructor(protected ctx: unknown) {}
}
