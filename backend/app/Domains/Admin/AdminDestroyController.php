<?php

namespace App\Domains\Admin;

use Illuminate\Http\Request;
use Illuminate\Http\Response;

/**
 * DELETE /api/admin/v1/{collection}/{id}: deletes by writing a tombstone; needs the version in If-Match.
 */
final class AdminDestroyController
{
    public function __invoke(Request $request, AdminApi $api, string $collection, string $id): Response
    {
        $spec = AdminResolver::collection($collection, 'DELETE', 'item');
        AdminResolver::checkId($id);
        $api->remove($spec, $id, AdminResolver::ifMatch($request));

        return new Response('', 204);
    }
}
