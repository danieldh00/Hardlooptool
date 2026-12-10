<?php

namespace App\Domains\Admin;

use Illuminate\Http\Request;

/**
 * Looks up the collection of a route and checks that the action is allowed on it (404 unknown, 405 with Allow).
 */
final class AdminResolver
{
    private const ID_PATTERN = '/^[A-Za-z0-9_-]{1,64}$/';

    /**
     * @param  'list'|'item'  $kind
     */
    public static function collection(string $name, string $method, string $kind): AdminCollection
    {
        $collection = AdminRegistry::find($name);
        if ($collection === null) {
            throw AdminError::notFound('Onbekende collectie');
        }
        $allowed = $collection->allowedMethods($kind === 'item');
        if (! in_array($method, $allowed, true)) {
            throw new AdminError(405, 'method_not_allowed', 'Deze collectie ondersteunt deze actie niet', headers: ['Allow' => implode(', ', $allowed)]);
        }

        return $collection;
    }

    public static function checkId(string $id): void
    {
        if (preg_match(self::ID_PATTERN, $id) !== 1) {
            throw AdminError::notFound('Record niet gevonden');
        }
    }

    /**
     * The If-Match header as a number (123 and "123" both work); 428 when missing, -1 when not a number.
     */
    public static function ifMatch(Request $request): float
    {
        $raw = $request->headers->get('If-Match');
        if ($raw === null) {
            throw new AdminError(428, 'precondition_required', 'Stuur de versie mee in If-Match');
        }
        $value = preg_replace('/^"|"$/', '', (string) preg_replace('/^W\//', '', trim($raw)));

        return is_numeric($value) ? (float) $value : -1.0;
    }
}
