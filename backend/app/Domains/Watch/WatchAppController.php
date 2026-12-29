<?php

namespace App\Domains\Watch;

use Illuminate\Auth\AuthenticationException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;

/** What the app on the Garmin watch calls. It has no account: the token from pairing decides. */
final class WatchAppController
{
    public function __construct(private readonly PairedWatch $watch, private readonly WatchItems $items) {}

    public function pair(): JsonResponse
    {
        $pair = $this->watch->begin();

        return (new JsonResponse($pair ?? ['error' => 'busy'], $pair === null ? 503 : 200))->header('Cache-Control', 'no-store');
    }

    public function items(Request $request): JsonResponse
    {
        $this->check($request);

        return (new JsonResponse(['items' => $this->items->all()]))->header('Cache-Control', 'no-store');
    }

    public function file(Request $request, string $id): Response|JsonResponse
    {
        $this->check($request);
        $file = $this->items->file($id);

        return $file === null
            ? new JsonResponse(['error' => 'not_found'], 404)
            : new Response($file, 200, ['Content-Type' => 'application/vnd.ant.fit', 'Content-Length' => (string) strlen($file), 'Cache-Control' => 'no-store']);
    }

    private function check(Request $request): void
    {
        if (! $this->watch->knows($request->bearerToken())) {
            throw new AuthenticationException;
        }
    }
}
