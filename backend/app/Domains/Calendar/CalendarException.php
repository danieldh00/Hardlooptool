<?php

namespace App\Domains\Calendar;

use Illuminate\Http\JsonResponse;
use RuntimeException;

/** An expected calendar failure with an HTTP status and a stable code for the SPA. Messages are Dutch UI text. */
final class CalendarException extends RuntimeException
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
