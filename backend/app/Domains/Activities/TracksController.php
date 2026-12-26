<?php

namespace App\Domains\Activities;

use Illuminate\Http\JsonResponse;

/** The GPS lines a device does not have yet. */
final class TracksController
{
    public function __invoke(TracksRequest $request, Tracks $tracks): JsonResponse
    {
        return (new JsonResponse($tracks->after($request->integer('after'))))->header('Cache-Control', 'no-store');
    }
}
