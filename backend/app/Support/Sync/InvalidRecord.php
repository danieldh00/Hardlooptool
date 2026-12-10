<?php

namespace App\Support\Sync;

use Illuminate\Http\JsonResponse;
use RuntimeException;

/**
 * A synced record failed validation. Rendered as HTTP 400 {"error":"invalid_request","message":...},
 * the same shape the previous (Node) API returned, so existing clients keep working.
 */
final class InvalidRecord extends RuntimeException
{
    public function render(): JsonResponse
    {
        return new JsonResponse(['error' => 'invalid_request', 'message' => $this->getMessage()], 400);
    }
}
