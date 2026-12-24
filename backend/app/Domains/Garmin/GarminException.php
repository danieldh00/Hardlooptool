<?php

namespace App\Domains\Garmin;

use Illuminate\Http\JsonResponse;
use RuntimeException;

/**
 * An expected Garmin failure with an HTTP status and a stable code for the SPA. Messages are Dutch UI text.
 * A failure at Garmin itself is 424, never 502/504: a proxy in front of the app replaces the body of those, and with it the message.
 */
final class GarminException extends RuntimeException
{
    public function __construct(string $message, public readonly int $status, public readonly string $errorCode)
    {
        parent::__construct($message);
    }

    public function render(): JsonResponse
    {
        return new JsonResponse(['error' => $this->errorCode, 'message' => $this->getMessage()], $this->status);
    }
}
