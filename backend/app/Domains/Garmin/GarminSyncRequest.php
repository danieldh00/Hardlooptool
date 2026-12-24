<?php

namespace App\Domains\Garmin;

use Illuminate\Foundation\Http\FormRequest;

/** Number of days to fetch, counted back from today. */
final class GarminSyncRequest extends FormRequest
{
    /**
     * @return array<mixed, mixed>
     */
    public function rules(): array
    {
        return ['days' => ['nullable', 'integer', 'min:1', 'max:120']];
    }
}
