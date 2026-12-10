<?php

namespace App\Domains\Admin;

use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * POST /api/admin/v1/{collection}: creates a record (the server picks id and version).
 */
final class AdminStoreController
{
    public function __invoke(Request $request, AdminApi $api, string $collection): JsonResponse
    {
        $spec = AdminResolver::collection($collection, 'POST', 'list');
        $item = $api->create($spec, AdminInput::body($request));
        $request->attributes->set(AdminAuthenticate::CREATED_ID, $item['id']);

        return new JsonResponse($item, 201);
    }
}
