<?php

namespace App\Domains\Admin;

use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * PUT /api/admin/v1/{collection}/{id}: changes the editable fields; needs the version in If-Match.
 */
final class AdminUpdateController
{
    public function __invoke(Request $request, AdminApi $api, string $collection, string $id): JsonResponse
    {
        $spec = AdminResolver::collection($collection, 'PUT', 'item');
        AdminResolver::checkId($id);
        $body = AdminInput::body($request);

        return new JsonResponse($api->update($spec, $id, $body, AdminResolver::ifMatch($request)));
    }
}
