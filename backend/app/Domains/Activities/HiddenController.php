<?php

namespace App\Domains\Activities;

use Illuminate\Http\JsonResponse;

/** Hides an imported training, lists the hidden ones and brings one back. */
final class HiddenController
{
    public function index(HiddenActivities $hidden): JsonResponse
    {
        return (new JsonResponse(['activities' => $hidden->all()]))->header('Cache-Control', 'no-store');
    }

    public function hide(HiddenActivities $hidden, string $id): JsonResponse
    {
        return $this->respond($hidden->hide($id));
    }

    public function restore(HiddenActivities $hidden, string $id): JsonResponse
    {
        return $this->respond($hidden->restore($id));
    }

    private function respond(bool $found): JsonResponse
    {
        return $found ? new JsonResponse(['ok' => true]) : new JsonResponse(['error' => 'not_found', 'message' => 'Training niet gevonden'], 404);
    }
}
