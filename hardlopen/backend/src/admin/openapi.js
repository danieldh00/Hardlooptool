const { CONTRACT_VERSION, COLLECTIONS, SCHEMAS } = require('./collections');

// Genereert de OpenAPI 3.1-beschrijving uit het register in collections.js.
// Niets hier is per collectie met de hand geschreven: een nieuwe collectie
// of een nieuw veld verschijnt vanzelf.

const pascal = (s) => s.replace(/(^|[-_])(\w)/g, (_, __, c) => c.toUpperCase());

function fieldSchema(f) {
  let s;
  switch (f.type) {
    case 'text':
    case 'textarea':
      s = { type: 'string' };
      break;
    case 'reference':
      s = { type: 'string', 'x-collection': f.collection };
      break;
    case 'number':
      s = { type: 'number' };
      break;
    case 'integer':
      s = { type: 'integer' };
      break;
    case 'boolean':
      s = { type: 'boolean' };
      break;
    case 'datetime':
      s = { type: 'integer', format: 'int64', description: 'Epoch-milliseconden' };
      break;
    case 'duration':
      s = { type: 'integer', description: 'Seconden' };
      break;
    case 'enum':
      s = { enum: f.options.map((o) => o.value) };
      if (!f.required) s.enum.push(null);
      break;
    case 'json':
      s = { $ref: f.schemaRef };
      break;
    default:
      throw new Error(`Onbekend veldtype ${f.type}`);
  }
  // In 3.1 mogen naast $ref andere sleutels staan.
  if (f.maxLength !== undefined) s.maxLength = f.maxLength;
  if (f.min !== undefined) s.minimum = f.min;
  if (f.max !== undefined) s.maximum = f.max;
  if (f.description) s.description = s.description ? `${f.description} (${s.description})` : f.description;
  if (!f.editable) s.readOnly = true;
  if (!f.required && typeof s.type === 'string' && f.type !== 'boolean') s.type = [s.type, 'null'];
  return { ...s, title: f.label, 'x-field-type': f.type, 'x-editable': Boolean(f.editable) };
}

const ENVELOPE = {
  id: { type: 'string', readOnly: true },
  version: { type: 'integer', format: 'int64', readOnly: true, description: 'Gelijk aan updatedAt; meesturen als If-Match' },
  updatedAt: { type: 'integer', format: 'int64', readOnly: true, description: 'Epoch ms, laatste wijziging (klok van het toestel of de server)' },
  changedAt: { type: 'integer', format: 'int64', readOnly: true, description: 'Epoch ms, servertijd van de laatste wijziging; hierop filtert ?since=' },
};

function buildOpenApi({ appVersion } = {}) {
  const schemas = {
    ...SCHEMAS,
    Summary: {
      type: 'object',
      properties: {
        generatedAt: { type: 'integer', format: 'int64' },
        weekKm: { type: ['number', 'null'] },
        weekRuns: { type: 'integer' },
        weekMinutes: { type: 'integer' },
        weekPlanned: { type: 'integer' },
        weekPlannedDone: { type: 'integer' },
        streakWeeks: { type: 'integer' },
        acwr: { type: ['number', 'null'], description: 'Belasting 7 dagen / gemiddelde van 28 dagen' },
        loadStatus: { type: ['string', 'null'], enum: ['laag', 'goed', 'opletten', 'hoog', null] },
        lastRunAt: { type: ['integer', 'null'], format: 'int64' },
        lastRunName: { type: ['string', 'null'] },
        lastRunKm: { type: ['number', 'null'] },
        lastRunPace: { type: ['integer', 'null'], description: 'Seconden per km' },
        lastRunAvgHr: { type: ['integer', 'null'] },
        predicted5k: { type: ['integer', 'null'], description: 'Seconden' },
        nextTrainingDate: { type: ['string', 'null'], description: 'JJJJ-MM-DD' },
        nextTrainingName: { type: ['string', 'null'] },
      },
    },
    Error: {
      type: 'object',
      required: ['error'],
      properties: { error: { type: 'string' }, message: { type: 'string', description: 'Nederlandstalige uitleg' }, current: { description: 'Bij version_conflict: het huidige item' } },
    },
    Tombstone: {
      type: 'object',
      required: ['id', 'version', 'deleted'],
      properties: { ...ENVELOPE, deleted: { const: true } },
    },
    Field: {
      type: 'object',
      required: ['name', 'label', 'type', 'editable'],
      properties: {
        name: { type: 'string' },
        label: { type: 'string' },
        type: { type: 'string', description: 'Vaste lijst; nieuwe types alleen met een minor-versie' },
        editable: { type: 'boolean' },
        required: { type: 'boolean' },
        maxLength: { type: 'integer' },
        min: { type: 'number' },
        max: { type: 'number' },
        options: { type: 'array', items: { type: 'object', properties: { value: {}, label: { type: 'string' } } } },
        collection: { type: 'string' },
        schemaRef: { type: 'string' },
        description: { type: 'string' },
      },
    },
    Meta: {
      type: 'object',
      properties: {
        contractVersion: { type: 'string' },
        app: { type: 'string' },
        appVersion: { type: 'string' },
        serverTime: { type: 'integer', format: 'int64' },
        collections: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              label: { type: 'string' },
              writable: { type: 'boolean' },
              creatable: { type: 'boolean' },
              deletable: { type: 'boolean' },
              titleField: { type: 'string' },
              count: { type: 'integer' },
              fields: { type: 'array', items: { $ref: '#/components/schemas/Field' } },
            },
          },
        },
      },
    },
  };

  const err = (description) => ({ description, content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } });
  const common = {
    401: err('Geen of ongeldig token'),
    429: err('Te veel verzoeken'),
  };
  const writeErrors = { 400: err('Ongeldige invoer'), 403: err('Token heeft geen write-scope') };
  const ifMatch = { name: 'If-Match', in: 'header', required: true, schema: { type: 'string' }, description: 'version van het item zoals laatst opgehaald' };
  const idParam = { name: 'id', in: 'path', required: true, schema: { type: 'string' } };
  const json = (schema) => ({ 'application/json': { schema } });

  const paths = {
    '/meta': {
      get: { operationId: 'getMeta', summary: 'Contract: collecties en velden', 'x-scope': 'read', responses: { 200: { description: 'OK', content: json({ $ref: '#/components/schemas/Meta' }) }, ...common } },
    },
    '/summary': {
      get: { operationId: 'getSummary', summary: 'Kerncijfers (week, belasting, laatste loopje) voor Home Assistant', 'x-scope': 'read', responses: { 200: { description: 'OK', content: json({ $ref: '#/components/schemas/Summary' }) }, ...common } },
    },
    '/openapi.json': {
      get: { operationId: 'getOpenApi', summary: 'Dit document', 'x-scope': 'read', responses: { 200: { description: 'OK', content: json({ type: 'object' }) }, ...common } },
    },
  };

  for (const c of COLLECTIONS) {
    const P = pascal(c.name);
    const properties = { ...ENVELOPE };
    for (const f of c.fields) properties[f.name] = fieldSchema(f);
    schemas[`${P}Item`] = {
      type: 'object',
      title: c.label,
      required: ['id', 'version', ...c.fields.filter((f) => f.required).map((f) => f.name)],
      properties,
      'x-collection': c.name,
      'x-title-field': c.titleField,
    };
    const itemOrTombstone = { oneOf: [{ $ref: `#/components/schemas/${P}Item` }, { $ref: '#/components/schemas/Tombstone' }] };
    schemas[`${P}List`] = {
      type: 'object',
      required: ['items', 'nextCursor', 'serverTime'],
      properties: {
        items: { type: 'array', items: itemOrTombstone },
        nextCursor: { type: ['string', 'null'] },
        serverTime: { type: 'integer', format: 'int64' },
      },
    };
    if (c.writable) {
      const editable = c.fields.filter((f) => f.editable);
      schemas[`${P}Input`] = {
        type: 'object',
        description: 'Alleen velden met editable: true worden overgenomen; andere sleutels worden genegeerd.',
        properties: Object.fromEntries(editable.map((f) => [f.name, fieldSchema(f)])),
        additionalProperties: true,
      };
    }

    const listOp = {
      operationId: `list${P}`,
      summary: `${c.label}: lijst (oplopend op changedAt, inclusief tombstones)`,
      'x-scope': 'read',
      parameters: [
        { name: 'since', in: 'query', schema: { type: 'integer', minimum: 0 }, description: 'Alleen items met changedAt >= since (inclusief)' },
        { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 500, default: 100 } },
        { name: 'cursor', in: 'query', schema: { type: 'string' }, description: 'nextCursor van de vorige pagina' },
      ],
      responses: { 200: { description: 'OK', content: json({ $ref: `#/components/schemas/${P}List` }) }, 400: err('Ongeldige parameter'), ...common },
    };
    const getOp = {
      operationId: `get${P}`,
      summary: `${c.label}: één item`,
      'x-scope': 'read',
      parameters: [idParam],
      responses: { 200: { description: 'OK (ook een tombstone)', content: json(itemOrTombstone) }, 404: err('Niet gevonden'), ...common },
    };
    const collPath = { get: listOp };
    const itemPath = { get: getOp };

    if (c.creatable) {
      collPath.post = {
        operationId: `create${P}`,
        summary: `${c.label}: nieuw item (server kiest id en version)`,
        'x-scope': 'write',
        requestBody: { required: true, content: json({ $ref: `#/components/schemas/${P}Input` }) },
        responses: { 201: { description: 'Aangemaakt', content: json({ $ref: `#/components/schemas/${P}Item` }) }, ...writeErrors, ...common },
      };
    }
    if (c.writable) {
      itemPath.put = {
        operationId: `update${P}`,
        summary: `${c.label}: wijzigen (ontbrekende velden blijven ongewijzigd)`,
        'x-scope': 'write',
        parameters: [idParam, ifMatch],
        requestBody: { required: true, content: json({ $ref: `#/components/schemas/${P}Input` }) },
        responses: {
          200: { description: 'OK', content: json({ $ref: `#/components/schemas/${P}Item` }) },
          ...writeErrors,
          404: err('Niet gevonden'),
          412: err('version_conflict: current bevat het huidige item'),
          428: err('If-Match ontbreekt'),
          ...common,
        },
      };
    }
    if (c.deletable) {
      itemPath.delete = {
        operationId: `delete${P}`,
        summary: `${c.label}: verwijderen (schrijft een tombstone)`,
        'x-scope': 'write',
        parameters: [idParam, ifMatch],
        responses: { 204: { description: 'Verwijderd' }, 403: writeErrors[403], 404: err('Niet gevonden'), 412: err('version_conflict'), 428: err('If-Match ontbreekt'), ...common },
      };
    }
    paths[`/${c.name}`] = collPath;
    paths[`/${c.name}/{id}`] = itemPath;
  }

  return {
    openapi: '3.1.0',
    info: {
      title: 'Hardlopen admin-API',
      version: CONTRACT_VERSION,
      description: 'Server-naar-server-API voor beheer vanuit een dashboard. Gegenereerd uit het collectieregister; zie DOCS.md voor het versiebeleid.',
      'x-app-version': appVersion,
    },
    servers: [{ url: '/api/admin/v1' }],
    security: [{ bearer: [] }],
    paths,
    components: {
      securitySchemes: {
        bearer: { type: 'http', scheme: 'bearer', description: 'admin_token_read (scope read) of admin_token_write (scopes read + write)' },
      },
      schemas,
    },
  };
}

module.exports = { buildOpenApi, fieldSchema };
