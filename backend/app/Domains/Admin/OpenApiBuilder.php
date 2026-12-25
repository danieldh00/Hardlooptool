<?php

namespace App\Domains\Admin;

use App\Domains\Trainings\TrainingCleaner;

/**
 * Generates the OpenAPI 3.1 description from the register. Nothing here is written per collection: a new collection or
 * field shows up by itself. Output is identical to the previous app (checked against a fixture).
 */
final class OpenApiBuilder
{
    /**
     * @return array<string, mixed>
     */
    public static function build(string $appVersion): array
    {
        $schemas = self::staticSchemas();
        $paths = [
            '/meta' => ['get' => ['operationId' => 'getMeta', 'summary' => 'Contract: collecties en velden', 'x-scope' => 'read', 'responses' => self::responses(200, ['$ref' => '#/components/schemas/Meta'])]],
            '/summary' => ['get' => ['operationId' => 'getSummary', 'summary' => 'Kerncijfers (week, belasting, laatste loopje) voor Home Assistant', 'x-scope' => 'read', 'responses' => self::responses(200, ['$ref' => '#/components/schemas/Summary'])]],
            '/openapi.json' => ['get' => ['operationId' => 'getOpenApi', 'summary' => 'Dit document', 'x-scope' => 'read', 'responses' => self::responses(200, ['type' => 'object'])]],
        ];

        foreach (AdminRegistry::collections() as $collection) {
            $name = self::pascal($collection->name);
            $schemas += self::collectionSchemas($collection, $name);
            $paths["/{$collection->name}"] = self::collectionPath($collection, $name);
            $paths["/{$collection->name}/{id}"] = self::itemPath($collection, $name);
        }

        return [
            'openapi' => '3.1.0',
            'info' => [
                'title' => 'Hardlopen admin-API',
                'version' => AdminRegistry::CONTRACT_VERSION,
                'description' => 'Server-naar-server-API voor beheer vanuit een dashboard. Gegenereerd uit het collectieregister; zie DOCS.md voor het versiebeleid.',
                'x-app-version' => $appVersion,
            ],
            'servers' => [['url' => '/api/admin/v1']],
            'security' => [['bearer' => []]],
            'paths' => $paths,
            'components' => [
                'securitySchemes' => ['bearer' => ['type' => 'http', 'scheme' => 'bearer', 'description' => 'admin_token_read (scope read) of admin_token_write (scopes read + write)']],
                'schemas' => $schemas,
            ],
        ];
    }

    /**
     * @return array<string, mixed>
     */
    public static function fieldSchema(AdminField $field): array
    {
        $schema = match ($field->type) {
            'text', 'textarea' => ['type' => 'string'],
            'reference' => ['type' => 'string', 'x-collection' => $field->collection],
            'number' => ['type' => 'number'],
            'integer' => ['type' => 'integer'],
            'boolean' => ['type' => 'boolean'],
            'datetime' => ['type' => 'integer', 'format' => 'int64', 'description' => 'Epoch-milliseconden'],
            'duration' => ['type' => 'integer', 'description' => 'Seconden'],
            'enum' => ['enum' => [...array_column($field->options ?? [], 'value'), ...($field->required ? [] : [null])]],
            'json' => ['$ref' => $field->schemaRef],
            default => throw new \LogicException("Unknown field type {$field->type}"),
        };
        if ($field->maxLength !== null) {
            $schema['maxLength'] = $field->maxLength;
        }
        if ($field->min !== null) {
            $schema['minimum'] = $field->min;
        }
        if ($field->max !== null) {
            $schema['maximum'] = $field->max;
        }
        if ($field->description !== null && $field->description !== '') {
            $existing = $schema['description'] ?? null;
            $schema['description'] = is_string($existing) ? "{$field->description} ({$existing})" : $field->description;
        }
        if (! $field->editable) {
            $schema['readOnly'] = true;
        }
        $type = $schema['type'] ?? null;
        if (! $field->required && is_string($type) && $field->type !== 'boolean') {
            $schema['type'] = [$type, 'null'];
        }

        return $schema + ['title' => $field->label, 'x-field-type' => $field->type, 'x-editable' => $field->editable];
    }

    /**
     * @return array<string, mixed>
     */
    private static function collectionSchemas(AdminCollection $collection, string $name): array
    {
        $properties = self::envelope();
        foreach ($collection->fields as $field) {
            $properties[$field->name] = self::fieldSchema($field);
        }
        $schemas = [
            "{$name}Item" => [
                'type' => 'object',
                'title' => $collection->label,
                'required' => ['id', 'version', ...array_map(static fn (AdminField $f): string => $f->name, array_values(array_filter($collection->fields, static fn (AdminField $f): bool => $f->required)))],
                'properties' => $properties,
                'x-collection' => $collection->name,
                'x-title-field' => $collection->titleField,
            ],
            "{$name}List" => [
                'type' => 'object',
                'required' => ['items', 'nextCursor', 'serverTime'],
                'properties' => [
                    'items' => ['type' => 'array', 'items' => self::itemOrTombstone($name)],
                    'nextCursor' => ['type' => ['string', 'null']],
                    'serverTime' => ['type' => 'integer', 'format' => 'int64'],
                ],
            ],
        ];
        if ($collection->writable) {
            $editable = [];
            foreach ($collection->fields as $field) {
                if ($field->editable) {
                    $editable[$field->name] = self::fieldSchema($field);
                }
            }
            $schemas["{$name}Input"] = [
                'type' => 'object',
                'description' => 'Alleen velden met editable: true worden overgenomen; andere sleutels worden genegeerd.',
                'properties' => $editable,
                'additionalProperties' => true,
            ];
        }

        return $schemas;
    }

    /**
     * @return array<string, mixed>
     */
    private static function collectionPath(AdminCollection $collection, string $name): array
    {
        $path = ['get' => [
            'operationId' => "list{$name}",
            'summary' => "{$collection->label}: lijst (oplopend op changedAt, inclusief tombstones)",
            'x-scope' => 'read',
            'parameters' => [
                ['name' => 'since', 'in' => 'query', 'schema' => ['type' => 'integer', 'minimum' => 0], 'description' => 'Alleen items met changedAt >= since (inclusief)'],
                ['name' => 'limit', 'in' => 'query', 'schema' => ['type' => 'integer', 'minimum' => 1, 'maximum' => 500, 'default' => 100]],
                ['name' => 'cursor', 'in' => 'query', 'schema' => ['type' => 'string'], 'description' => 'nextCursor van de vorige pagina'],
            ],
            'responses' => self::sorted([200 => ['description' => 'OK', 'content' => self::json(['$ref' => "#/components/schemas/{$name}List"])], 400 => self::error('Ongeldige parameter')] + self::common()),
        ]];
        if ($collection->creatable) {
            $path['post'] = [
                'operationId' => "create{$name}",
                'summary' => "{$collection->label}: nieuw item (server kiest id en version)",
                'x-scope' => 'write',
                'requestBody' => ['required' => true, 'content' => self::json(['$ref' => "#/components/schemas/{$name}Input"])],
                'responses' => self::sorted([201 => ['description' => 'Aangemaakt', 'content' => self::json(['$ref' => "#/components/schemas/{$name}Item"])]] + self::writeErrors() + self::common()),
            ];
        }

        return $path;
    }

    /**
     * @return array<string, mixed>
     */
    private static function itemPath(AdminCollection $collection, string $name): array
    {
        $idParam = ['name' => 'id', 'in' => 'path', 'required' => true, 'schema' => ['type' => 'string']];
        $ifMatch = ['name' => 'If-Match', 'in' => 'header', 'required' => true, 'schema' => ['type' => 'string'], 'description' => 'version van het item zoals laatst opgehaald'];
        $path = ['get' => [
            'operationId' => "get{$name}",
            'summary' => "{$collection->label}: één item",
            'x-scope' => 'read',
            'parameters' => [$idParam],
            'responses' => self::sorted([200 => ['description' => 'OK (ook een tombstone)', 'content' => self::json(self::itemOrTombstone($name))], 404 => self::error('Niet gevonden')] + self::common()),
        ]];
        if ($collection->writable) {
            $path['put'] = [
                'operationId' => "update{$name}",
                'summary' => "{$collection->label}: wijzigen (ontbrekende velden blijven ongewijzigd)",
                'x-scope' => 'write',
                'parameters' => [$idParam, $ifMatch],
                'requestBody' => ['required' => true, 'content' => self::json(['$ref' => "#/components/schemas/{$name}Input"])],
                'responses' => self::sorted([
                    200 => ['description' => 'OK', 'content' => self::json(['$ref' => "#/components/schemas/{$name}Item"])],
                    404 => self::error('Niet gevonden'),
                    412 => self::error('version_conflict: current bevat het huidige item'),
                    428 => self::error('If-Match ontbreekt'),
                ] + self::writeErrors() + self::common()),
            ];
        }
        if ($collection->deletable) {
            $path['delete'] = [
                'operationId' => "delete{$name}",
                'summary' => "{$collection->label}: verwijderen (schrijft een tombstone)",
                'x-scope' => 'write',
                'parameters' => [$idParam, $ifMatch],
                'responses' => self::sorted([
                    204 => ['description' => 'Verwijderd'],
                    403 => self::writeErrors()[403],
                    404 => self::error('Niet gevonden'),
                    412 => self::error('version_conflict'),
                    428 => self::error('If-Match ontbreekt'),
                ] + self::common()),
            ];
        }

        return $path;
    }

    /**
     * @return array<string, mixed>
     */
    private static function itemOrTombstone(string $name): array
    {
        return ['oneOf' => [['$ref' => "#/components/schemas/{$name}Item"], ['$ref' => '#/components/schemas/Tombstone']]];
    }

    /**
     * @param  array<string, mixed>  $schema
     * @return array<int, array<string, mixed>>
     */
    private static function responses(int $status, array $schema): array
    {
        return self::sorted([$status => ['description' => 'OK', 'content' => self::json($schema)]] + self::common());
    }

    /**
     * @return array<int, array<string, mixed>>
     */
    private static function common(): array
    {
        return [401 => self::error('Geen of ongeldig token'), 429 => self::error('Te veel verzoeken')];
    }

    /**
     * @return array<int, array<string, mixed>>
     */
    private static function writeErrors(): array
    {
        return [400 => self::error('Ongeldige invoer'), 403 => self::error('Token heeft geen write-scope')];
    }

    /**
     * @return array<string, mixed>
     */
    private static function error(string $description): array
    {
        return ['description' => $description, 'content' => self::json(['$ref' => '#/components/schemas/Error'])];
    }

    /**
     * @param  array<string, mixed>  $schema
     * @return array<string, array<string, mixed>>
     */
    private static function json(array $schema): array
    {
        return ['application/json' => ['schema' => $schema]];
    }

    /**
     * @template T
     *
     * @param  array<int, T>  $responses
     * @return array<int, T>
     */
    private static function sorted(array $responses): array
    {
        ksort($responses);

        return $responses;
    }

    private static function pascal(string $name): string
    {
        return (string) preg_replace_callback('/(^|[-_])(\w)/', static fn (array $m): string => strtoupper($m[2]), $name);
    }

    /**
     * @return array<string, array<string, mixed>>
     */
    private static function envelope(): array
    {
        return [
            'id' => ['type' => 'string', 'readOnly' => true],
            'version' => ['type' => 'integer', 'format' => 'int64', 'readOnly' => true, 'description' => 'Gelijk aan updatedAt; meesturen als If-Match'],
            'updatedAt' => ['type' => 'integer', 'format' => 'int64', 'readOnly' => true, 'description' => 'Epoch ms, laatste wijziging (klok van het toestel of de server)'],
            'changedAt' => ['type' => 'integer', 'format' => 'int64', 'readOnly' => true, 'description' => 'Epoch ms, servertijd van de laatste wijziging; hierop filtert ?since='],
        ];
    }

    /**
     * Schemas that do not depend on one collection.
     *
     * @return array<string, mixed>
     */
    private static function staticSchemas(): array
    {
        $step = [
            'type' => 'object',
            'required' => ['type', 'kind', 'duration'],
            'additionalProperties' => false,
            'properties' => [
                'type' => ['const' => 'step'],
                'kind' => ['type' => 'string', 'enum' => TrainingCleaner::KINDS, 'description' => 'Soort stap'],
                'duration' => ['type' => 'integer', 'minimum' => TrainingCleaner::MIN_STEP, 'maximum' => TrainingCleaner::MAX_STEP, 'description' => 'Duur in seconden'],
                'label' => ['type' => 'string', 'maxLength' => TrainingCleaner::LABEL_LENGTH],
                'target' => ['type' => 'string', 'enum' => TrainingCleaner::TARGETS, 'description' => 'Optioneel doeltempo (trainingszone)'],
                'distance' => ['type' => 'integer', 'minimum' => TrainingCleaner::MIN_DISTANCE, 'maximum' => TrainingCleaner::MAX_DISTANCE, 'description' => 'Optioneel doel in meters'],
            ],
        ];
        $schemas = [
            'TrainingStep' => $step,
            'TrainingRepeat' => [
                'type' => 'object',
                'required' => ['type', 'times', 'steps'],
                'additionalProperties' => false,
                'properties' => [
                    'type' => ['const' => 'repeat'],
                    'times' => ['type' => 'integer', 'minimum' => 1, 'maximum' => TrainingCleaner::MAX_REPEAT],
                    'steps' => ['type' => 'array', 'minItems' => 1, 'maxItems' => TrainingCleaner::MAX_INNER_STEPS, 'items' => ['$ref' => '#/components/schemas/TrainingStep']],
                ],
            ],
            'TrainingItems' => [
                'type' => 'array',
                'minItems' => 1,
                'maxItems' => TrainingCleaner::MAX_ITEMS,
                'description' => 'Stappen en herhaalblokken (één niveau diep), samen maximaal '.(TrainingCleaner::MAX_TOTAL / 3600).' uur',
                'items' => ['oneOf' => [['$ref' => '#/components/schemas/TrainingStep'], ['$ref' => '#/components/schemas/TrainingRepeat']]],
            ],
            'BestEfforts' => ['type' => ['object', 'null'], 'additionalProperties' => ['type' => 'integer', 'minimum' => 1], 'description' => 'Sleutel = afstand in meters (400, 1000, 3000, 5000, 10000, 21098, 42195), waarde = snelste tijd in seconden'],
            'ProgramTrainings' => [
                'type' => 'array',
                'items' => [
                    'type' => 'object',
                    'properties' => [
                        'presetId' => ['type' => 'string'],
                        'trainingId' => ['type' => 'string', 'description' => "Zoals in history.trainingId: 'preset-<presetId>'"],
                        'week' => ['type' => 'integer'],
                        'session' => ['type' => 'integer'],
                        'name' => ['type' => 'string'],
                        'summary' => ['type' => 'string'],
                        'totalDuration' => ['type' => 'integer', 'description' => 'Seconden'],
                        'completed' => ['type' => 'boolean'],
                        'completedAt' => ['type' => ['integer', 'null'], 'description' => 'Epoch ms van het laatste afgeronde loopje'],
                    ],
                ],
            ],
            'Summary' => [
                'type' => 'object',
                'properties' => [
                    'generatedAt' => ['type' => 'integer', 'format' => 'int64'],
                    'weekKm' => ['type' => ['number', 'null']],
                    'weekRuns' => ['type' => 'integer'],
                    'weekMinutes' => ['type' => 'integer'],
                    'weekPlanned' => ['type' => 'integer'],
                    'weekPlannedDone' => ['type' => 'integer'],
                    'streakWeeks' => ['type' => 'integer'],
                    'acwr' => ['type' => ['number', 'null'], 'description' => 'Belasting 7 dagen / gemiddelde van 28 dagen'],
                    'loadStatus' => ['type' => ['string', 'null'], 'enum' => ['laag', 'goed', 'opletten', 'hoog', null]],
                    'lastRunAt' => ['type' => ['integer', 'null'], 'format' => 'int64'],
                    'lastRunName' => ['type' => ['string', 'null']],
                    'lastRunKm' => ['type' => ['number', 'null']],
                    'lastRunPace' => ['type' => ['integer', 'null'], 'description' => 'Seconden per km'],
                    'lastRunAvgHr' => ['type' => ['integer', 'null']],
                    'predicted5k' => ['type' => ['integer', 'null'], 'description' => 'Seconden'],
                    'nextTrainingDate' => ['type' => ['string', 'null'], 'description' => 'JJJJ-MM-DD'],
                    'nextTrainingName' => ['type' => ['string', 'null']],
                ],
            ],
            'Error' => [
                'type' => 'object',
                'required' => ['error'],
                'properties' => ['error' => ['type' => 'string'], 'message' => ['type' => 'string', 'description' => 'Nederlandstalige uitleg'], 'current' => ['description' => 'Bij version_conflict: het huidige item']],
            ],
            'Tombstone' => [
                'type' => 'object',
                'required' => ['id', 'version', 'deleted'],
                'properties' => self::envelope() + ['deleted' => ['const' => true]],
            ],
            'Field' => [
                'type' => 'object',
                'required' => ['name', 'label', 'type', 'editable'],
                'properties' => [
                    'name' => ['type' => 'string'],
                    'label' => ['type' => 'string'],
                    'type' => ['type' => 'string', 'description' => 'Vaste lijst; nieuwe types alleen met een minor-versie'],
                    'editable' => ['type' => 'boolean'],
                    'required' => ['type' => 'boolean'],
                    'maxLength' => ['type' => 'integer'],
                    'min' => ['type' => 'number'],
                    'max' => ['type' => 'number'],
                    'options' => ['type' => 'array', 'items' => ['type' => 'object', 'properties' => ['value' => new \stdClass, 'label' => ['type' => 'string']]]],
                    'collection' => ['type' => 'string'],
                    'schemaRef' => ['type' => 'string'],
                    'description' => ['type' => 'string'],
                ],
            ],
            'Meta' => [
                'type' => 'object',
                'properties' => [
                    'contractVersion' => ['type' => 'string'],
                    'app' => ['type' => 'string'],
                    'appVersion' => ['type' => 'string'],
                    'serverTime' => ['type' => 'integer', 'format' => 'int64'],
                    'collections' => [
                        'type' => 'array',
                        'items' => [
                            'type' => 'object',
                            'properties' => [
                                'name' => ['type' => 'string'],
                                'label' => ['type' => 'string'],
                                'writable' => ['type' => 'boolean'],
                                'creatable' => ['type' => 'boolean'],
                                'deletable' => ['type' => 'boolean'],
                                'titleField' => ['type' => 'string'],
                                'count' => ['type' => 'integer'],
                                'fields' => ['type' => 'array', 'items' => ['$ref' => '#/components/schemas/Field']],
                            ],
                        ],
                    ],
                ],
            ],
        ];

        return $schemas;
    }
}
