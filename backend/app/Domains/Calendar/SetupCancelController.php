<?php

namespace App\Domains\Calendar;

use Illuminate\Http\JsonResponse;

final class SetupCancelController
{
    public function __invoke(GraphSetup $setup, string $id): JsonResponse
    {
        $setup->cancel($id);

        return new JsonResponse(['ok' => true]);
    }
}
