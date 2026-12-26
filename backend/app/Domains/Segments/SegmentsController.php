<?php

namespace App\Domains\Segments;

use Illuminate\Http\JsonResponse;

final class SegmentsController
{
    public function index(Segments $segments): JsonResponse
    {
        return $this->respond($segments);
    }

    public function store(StoreSegmentRequest $request, Segments $segments): JsonResponse
    {
        $id = $segments->add($request->string('name')->trim()->toString(), $request->string('sport')->toString(), $request->integer('distance'), $request->string('points')->toString());

        return $this->respond($segments, ['id' => $id], 201);
    }

    public function remove(Segments $segments, string $id): JsonResponse
    {
        if (! $segments->remove($id)) {
            return new JsonResponse(['error' => 'not_found', 'message' => 'Segment niet gevonden'], 404);
        }

        return $this->respond($segments);
    }

    /**
     * @param  array<string, string>  $extra
     */
    private function respond(Segments $segments, array $extra = [], int $status = 200): JsonResponse
    {
        return (new JsonResponse([...$extra, 'segments' => $segments->all()], $status))->header('Cache-Control', 'no-store');
    }
}
