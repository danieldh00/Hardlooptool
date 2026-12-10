<?php

namespace App\Domains\Calendar;

use Illuminate\Http\JsonResponse;

final class SetupStartController
{
    public function __invoke(SetupRequest $request, GraphSetup $setup): JsonResponse
    {
        return (new JsonResponse($setup->start(mb_strtolower($request->string('mailbox')->toString()))))->header('Cache-Control', 'no-store');
    }
}
