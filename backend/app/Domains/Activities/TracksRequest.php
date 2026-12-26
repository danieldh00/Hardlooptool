<?php

namespace App\Domains\Activities;

use Illuminate\Foundation\Http\FormRequest;

final class TracksRequest extends FormRequest
{
    /**
     * @return array<string, list<string>>
     */
    public function rules(): array
    {
        return ['after' => ['sometimes', 'integer', 'min:0', 'max:9000000000000']];
    }
}
