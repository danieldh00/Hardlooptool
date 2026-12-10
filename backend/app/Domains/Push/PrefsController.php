<?php

namespace App\Domains\Push;

use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

final class PrefsController
{
    public function __invoke(Request $request, PushService $push): JsonResponse
    {
        $request->validate(['prefs' => ['required', 'array']]);
        $prefs = $request->input('prefs');

        return new JsonResponse(['ok' => true, 'prefs' => $push->savePrefs(is_array($prefs) ? $prefs : [])]);
    }
}
