<?php

namespace App\Domains\Sync;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Body of POST /api/sync: batches of changed records per collection. Record contents are validated per collection
 * by the collection's cleaner (the rules of the offline clients), this only guards the shape and the batch size.
 */
final class SyncRequest extends FormRequest
{
    /**
     * @return array<string, list<string>>
     */
    public function rules(): array
    {
        return [
            'trainings' => ['sometimes', 'nullable', 'array', 'max:500'],
            'trainings.*' => ['array'],
            'history' => ['sometimes', 'nullable', 'array', 'max:5000'],
            'history.*' => ['array'],
            'profile' => ['sometimes', 'nullable', 'array', 'max:5'],
            'profile.*' => ['array'],
        ];
    }
}
