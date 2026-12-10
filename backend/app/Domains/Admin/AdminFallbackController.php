<?php

namespace App\Domains\Admin;

use Illuminate\Http\JsonResponse;

/**
 * Everything else under /api/admin/v1: 405 with Allow for a known collection with the wrong method, otherwise 404.
 */
final class AdminFallbackController
{
    public function __invoke(string $path): JsonResponse
    {
        $segments = array_values(array_filter(explode('/', $path), static fn (string $part): bool => $part !== ''));
        $collection = $segments === [] || count($segments) > 2 ? null : AdminRegistry::find($segments[0]);
        if ($collection !== null) {
            $allowed = $collection->allowedMethods(count($segments) === 2);
            throw new AdminError(405, 'method_not_allowed', 'Deze collectie ondersteunt deze actie niet', headers: ['Allow' => implode(', ', $allowed)]);
        }

        throw AdminError::notFound();
    }
}
