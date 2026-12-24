<?php

namespace App\Domains\Garmin;

use Illuminate\Foundation\Http\FormRequest;

/** The key is an opaque string; the expiry date is optional but needed for the reminder. */
final class GarminKeyRequest extends FormRequest
{
    /**
     * @return array<mixed, mixed>
     */
    public function rules(): array
    {
        return [
            'key' => ['required', 'string', 'min:16', 'max:4096', 'regex:/^\S+$/'],
            'expiresOn' => ['nullable', 'date_format:Y-m-d', 'after:today'],
        ];
    }

    /**
     * @return array<string, string>
     */
    public function messages(): array
    {
        return [
            'key.regex' => 'De sleutel bevat geen spaties of regeleinden.',
            'key.min' => 'Die sleutel is te kort.',
            'expiresOn.after' => 'De vervaldatum moet in de toekomst liggen.',
            'expiresOn.date_format' => 'Gebruik een datum zoals 2027-03-01.',
        ];
    }
}
