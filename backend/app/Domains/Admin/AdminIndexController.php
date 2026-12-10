<?php

namespace App\Domains\Admin;

use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * GET /api/admin/v1/{collection}: a page of records ascending by changedAt (?since=, ?limit=, ?cursor=).
 */
final class AdminIndexController
{
    public function __invoke(Request $request, AdminApi $api, string $collection): JsonResponse
    {
        $spec = AdminResolver::collection($collection, 'GET', 'list');
        $since = self::number($request->query('since'), 0, PHP_INT_MAX, 0, 'since moet een tijd in epoch-milliseconden zijn');
        $limit = self::number($request->query('limit'), 1, 500, 100, 'limit moet tussen 1 en 500 liggen');
        $after = null;
        $cursor = $request->query('cursor');
        if ($cursor !== null) {
            $after = is_string($cursor) ? AdminCursor::decode($cursor) : null;
            if ($after === null) {
                throw AdminError::invalid('Ongeldige cursor');
            }
        }

        return new JsonResponse($api->list($spec, $since, $after, $limit));
    }

    private static function number(mixed $value, int $min, int $max, int $default, string $message): int
    {
        if ($value === null) {
            return $default;
        }
        if (! is_string($value) || preg_match('/^\d{1,18}$/', $value) !== 1) {
            throw AdminError::invalid($message);
        }
        $number = (int) $value;

        return $number < $min || $number > $max ? throw AdminError::invalid($message) : $number;
    }
}
