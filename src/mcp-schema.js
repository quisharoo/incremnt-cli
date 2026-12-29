import { z } from 'zod';

function schemaType(schema) {
  return Array.isArray(schema?.type) ? schema.type.find((type) => type !== 'null') : schema?.type;
}

export function zodFromJsonSchema(schema = {}) {
  let field;
  if (Array.isArray(schema.enum) && schema.enum.length > 0) {
    field = z.enum(schema.enum);
  } else if (Array.isArray(schema.oneOf) && schema.oneOf.length > 0) {
    field = z.union(schema.oneOf.map((item) => zodFromJsonSchema(item)));
  } else if (schemaType(schema) === 'integer') {
    field = z.number().int();
  } else if (schemaType(schema) === 'number') {
    field = z.number();
  } else if (schemaType(schema) === 'boolean') {
    field = z.boolean();
  } else if (schemaType(schema) === 'array') {
    field = z.array(zodFromJsonSchema(schema.items ?? {}));
    if (schema.maxItems != null) field = field.max(schema.maxItems);
  } else if (schemaType(schema) === 'object') {
    field = schema.properties ? zodObjectFromJsonSchema(schema) : z.record(z.string(), z.any());
  } else {
    field = schema.format === 'date' ? z.iso.date() : z.string();
  }

  if (typeof schema.minimum === 'number' && typeof field.min === 'function') field = field.min(schema.minimum);
  if (typeof schema.maximum === 'number' && typeof field.max === 'function') field = field.max(schema.maximum);
  if (typeof schema.minLength === 'number' && typeof field.min === 'function') field = field.min(schema.minLength);
  if (typeof schema.maxLength === 'number' && typeof field.max === 'function') field = field.max(schema.maxLength);
  // Advertise defaults without inserting values before the service resolves them.
  if (schema.default !== undefined) field = field.meta({ default: schema.default });
  if (schema.description) field = field.describe(schema.description);
  if (Array.isArray(schema.type) && schema.type.includes('null')) field = field.nullable();
  return field;
}

function zodShapeFromJsonSchema(schema = {}) {
  const required = new Set(schema.required ?? []);
  return Object.fromEntries(Object.entries(schema.properties ?? {}).map(([name, property]) => {
    const field = zodFromJsonSchema(property);
    return [name, required.has(name) ? field : field.optional()];
  }));
}

// A plain z.object drops unknown keys silently, so honour additionalProperties:
// false. Otherwise a misspelt field changes what a call does without an error.
export function zodObjectFromJsonSchema(schema = {}) {
  const shape = zodShapeFromJsonSchema(schema);
  return schema.additionalProperties === false ? z.strictObject(shape) : z.object(shape);
}
