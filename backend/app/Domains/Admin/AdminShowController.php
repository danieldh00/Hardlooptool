<?php

namespace App\Domains\Admin;

use Illuminate\Http\JsonResponse;

/**
 * GET /api/admin/v1/{collection}/{id}: one record (a tombstone included).
 */
final class AdminShowController
{
    public function __invoke(AdminApi $api, string $collection, string $id): JsonResponse
    {
        $spec = AdminResolver::collection($collection, 'GET', 'item');
        AdminResolver::checkId($id);

        return new JsonResponse($api->get($spec, $id) ?? throw AdminError::notFound('Record niet gevonden'));
    }
}
