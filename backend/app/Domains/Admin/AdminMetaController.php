<?php

namespace App\Domains\Admin;

use Illuminate\Http\JsonResponse;

/**
 * GET /api/admin/v1/meta: the contract (collections, fields) with the number of records.
 */
final class AdminMetaController
{
    public function __invoke(AdminApi $api): JsonResponse
    {
        return new JsonResponse($api->meta());
    }
}
