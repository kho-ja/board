import type { BlockData, FieldDef, FieldValue } from '#/types'

export interface ObjectSchemaLike {
  id: string
  name: string
  fields: readonly FieldDef[]
}

export interface ResolvedObjectFields<
  TSchema extends ObjectSchemaLike = ObjectSchemaLike,
> {
  schema: TSchema | undefined
  fields: Record<string, FieldValue>
}

/**
 * Look up a custom object block's schema definition and map its stored
 * `fieldId -> value` entries to human-readable `field.name -> value` keys,
 * preserving raw keys verbatim for orphaned fields or missing schemas.
 */
export function resolveObjectFields<TSchema extends ObjectSchemaLike>(
  data: BlockData,
  types: readonly TSchema[] = [],
  kindOverride?: string,
): ResolvedObjectFields<TSchema> {
  if (!('values' in data)) {
    return { schema: undefined, fields: {} }
  }

  const raw = (data.values ?? {}) as Record<string, FieldValue>
  const schemaId = 'schemaId' in data ? data.schemaId : undefined
  const kind = kindOverride ?? data.kind
  const schema = types.find((t) => t.id === schemaId || t.id === kind)
  if (!schema) {
    return { schema: undefined, fields: { ...raw } }
  }

  const fieldNameById = new Map(schema.fields.map((f) => [f.id, f.name]))
  const fields: Record<string, FieldValue> = {}
  for (const [key, value] of Object.entries(raw)) {
    fields[fieldNameById.get(key) ?? key] = value
  }
  return { schema, fields }
}
