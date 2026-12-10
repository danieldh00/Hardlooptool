<?php

namespace App\Domains\Admin;

use Illuminate\Http\JsonResponse;
use RuntimeException;

/**
 * An error of the admin API, rendered as {"error": code, "message": ..., ...extra} like the previous (Node) API.
 */
final class AdminError extends RuntimeException
{
    /**
     * @param  array<string, mixed>  $extra
     * @param  array<string, string>  $headers
     */
    public function __construct(
        public readonly int $status,
        public readonly string $errorCode,
        string $message = '',
        private readonly array $extra = [],
        private readonly array $headers = [],
    ) {
        parent::__construct($message);
    }

    public static function notFound(string $message = ''): self
    {
        return new self(404, 'not_found', $message);
    }

    public static function invalid(string $message): self
    {
        return new self(400, 'invalid_request', $message);
    }

    public function render(): JsonResponse
    {
        $body = ['error' => $this->errorCode] + ($this->getMessage() !== '' ? ['message' => $this->getMessage()] : []) + $this->extra;

        return new JsonResponse($body, $this->status, $this->headers);
    }
}
