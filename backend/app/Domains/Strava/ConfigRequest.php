<?php

namespace App\Domains\Strava;

use Illuminate\Foundation\Http\FormRequest;

/** Client id is a number, the secret hex (usually 40 characters). An empty secret keeps the stored one. */
final class ConfigRequest extends FormRequest
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'clientId' => ['required', 'string', 'regex:/^\d{1,12}$/'],
            'clientSecret' => ['nullable', 'string', 'regex:/^[0-9a-fA-F]{20,80}$/'],
        ];
    }

    /**
     * @return array<string, string>
     */
    public function messages(): array
    {
        return [
            'clientId.regex' => 'Client-id is een getal, zoals Strava het toont.',
            'clientSecret.regex' => 'Client-secret bestaat uit letters a-f en cijfers (40 tekens).',
        ];
    }
}
