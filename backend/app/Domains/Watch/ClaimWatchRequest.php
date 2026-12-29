<?php

namespace App\Domains\Watch;

use Illuminate\Foundation\Http\FormRequest;

/** POST /api/watch-app/claim: the code on the screen of the watch. */
final class ClaimWatchRequest extends FormRequest
{
    /**
     * @return array<string, list<string>>
     */
    public function rules(): array
    {
        return ['code' => ['required', 'string', 'digits:6']];
    }
}
