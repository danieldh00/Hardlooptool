<?php

namespace App\Domains\Activities;

use Illuminate\Http\JsonResponse;

final class ImportController
{
    public function __invoke(ImportRequest $request, HealthImporter $importer): JsonResponse
    {
        $list = $request->input('activities');

        return new JsonResponse($importer->import(is_array($list) ? array_values($list) : []));
    }
}
