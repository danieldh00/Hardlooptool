<?php

namespace App\Domains\Admin;

use Illuminate\Http\Request;
use stdClass;

/**
 * Reads and checks the body of a write request: only the type is checked here (like the previous API); the content
 * (limits, required steps) is validated by the cleaner of the collection.
 */
final class AdminInput
{
    private const REFERENCE_PATTERN = '/^[A-Za-z0-9_-]{6,64}$/';

    /**
     * The JSON object of the request body ([] for an empty body).
     *
     * @return array<string, mixed>
     */
    public static function body(Request $request): array
    {
        $raw = $request->getContent();
        if (trim($raw) === '') {
            return [];
        }
        $decoded = json_decode($raw);
        if (json_last_error() !== JSON_ERROR_NONE || (! $decoded instanceof stdClass && ! is_array($decoded))) {
            throw new AdminError(400, 'invalid_json', 'Ongeldige JSON');
        }
        if (! $decoded instanceof stdClass) {
            throw AdminError::invalid('Verwacht een JSON-object');
        }
        $object = json_decode($raw, true);

        /** @var array<string, mixed> */
        return is_array($object) ? $object : [];
    }

    /**
     * Takes only the editable fields; every other key (id, version, computed or unknown fields) is ignored, so a fetched
     * item can be sent back unchanged.
     *
     * @param  array<string, mixed>  $body
     * @return array<string, mixed>
     */
    public static function pickEditable(AdminCollection $collection, array $body): array
    {
        $out = [];
        foreach ($collection->fields as $field) {
            if (! $field->editable || ! array_key_exists($field->name, $body)) {
                continue;
            }
            self::check($field, $body[$field->name]);
            $out[$field->name] = $body[$field->name];
        }

        return $out;
    }

    private static function check(AdminField $field, mixed $value): void
    {
        if ($value === null && ! $field->required && $field->type !== 'boolean') {
            return;
        }
        switch ($field->type) {
            case 'text':
            case 'textarea':
            case 'reference':
                if (! is_string($value)) {
                    throw self::bad($field, 'moet tekst zijn');
                }
                if ($field->maxLength !== null && self::length($value) > $field->maxLength) {
                    throw self::bad($field, "mag maximaal {$field->maxLength} tekens zijn");
                }
                if ($field->type === 'reference' && preg_match(self::REFERENCE_PATTERN, $value) !== 1) {
                    throw self::bad($field, 'is geen geldig id');
                }
                break;
            case 'boolean':
                if (! is_bool($value)) {
                    throw self::bad($field, 'moet true of false zijn');
                }
                break;
            case 'number':
            case 'integer':
            case 'datetime':
            case 'duration':
                if ((! is_int($value) && ! is_float($value)) || ! is_finite($value)) {
                    throw self::bad($field, 'moet een getal zijn');
                }
                if ($field->type !== 'number' && floor($value) !== (float) $value) {
                    throw self::bad($field, 'moet een geheel getal zijn');
                }
                if ($field->min !== null && $value < $field->min) {
                    throw self::bad($field, "moet minstens {$field->min} zijn");
                }
                if ($field->max !== null && $value > $field->max) {
                    throw self::bad($field, "mag hoogstens {$field->max} zijn");
                }
                break;
            case 'enum':
                if (! in_array($value, array_column($field->options ?? [], 'value'), true)) {
                    throw self::bad($field, 'heeft een onbekende waarde');
                }
                break;
            default:
                break; // json: validated by the cleaner
        }
    }

    private static function bad(AdminField $field, string $message): AdminError
    {
        return AdminError::invalid("Veld '{$field->name}' {$message}");
    }

    /** Length in UTF-16 code units, as JavaScript counted it. */
    private static function length(string $value): int
    {
        return intdiv(strlen(mb_convert_encoding($value, 'UTF-16LE', 'UTF-8')), 2);
    }
}
