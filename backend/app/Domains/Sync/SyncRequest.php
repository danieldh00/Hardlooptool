<?php

namespace App\Domains\Sync;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Http\JsonResponse;

/**
 * Body of POST /api/sync: batches of changed records per collection. Record contents are validated per collection
 * by the collection's cleaner (the rules of the offline clients), this only guards the shape and the batch size.
 */
final class SyncRequest extends FormRequest
{
    /**
     * Laravel reads a body it cannot decode as an empty one. Answering that with 200 would tell the client that its
     * changes arrived; a 400 makes it look for the record that breaks the body.
     */
    protected function prepareForValidation(): void
    {
        $body = $this->getContent();
        if ($body !== '' && ! json_validate($body)) {
            throw new HttpResponseException(new JsonResponse(['error' => 'invalid_json', 'message' => 'De gegevens zijn niet leesbaar'], 400));
        }
    }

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
