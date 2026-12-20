<?php

namespace App\Domains\Routeplanner;

use Illuminate\Http\JsonResponse;

/**
 * Which tiles of the road cache are loaded around a point, so the page can draw the area that is already in the cache and
 * show that a new preload extends it instead of replacing it: {"tileLat", "tileLon", "tiles": [[x, y], ...]}.
 */
final class RouteCoverageController
{
    public function __invoke(RouteCoverageRequest $request, RouteTiles $tiles): JsonResponse
    {
        /** @var array{lat: numeric-string|float|int, lon: numeric-string|float|int, radius: numeric-string|int} $input */
        $input = $request->validated();
        $size = $tiles->tileSize();

        return new JsonResponse([
            'tileLat' => $size['lat'],
            'tileLon' => $size['lon'],
            'tiles' => $tiles->cached($tiles->covering((float) $input['lat'], (float) $input['lon'], (int) $input['radius'])),
        ]);
    }
}
