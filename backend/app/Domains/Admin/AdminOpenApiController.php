<?php

namespace App\Domains\Admin;

use Illuminate\Http\JsonResponse;

/**
 * GET /api/admin/v1/openapi.json: the OpenAPI 3.1 description, generated from the register.
 */
final class AdminOpenApiController
{
    public function __invoke(): JsonResponse
    {
        $version = config('app.version');

        return new JsonResponse(OpenApiBuilder::build(is_string($version) ? $version : '0.0.0'));
    }
}
