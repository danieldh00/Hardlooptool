<?php

namespace App\Domains\Account;

use Illuminate\Contracts\Validation\ValidationRule;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

/**
 * The athlete the app draws for the signed-in user.
 */
final class UpdateAthleteRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user() !== null;
    }

    /**
     * @return array<string, list<ValidationRule|string>>
     */
    public function rules(): array
    {
        return ['athlete' => ['required', 'string', Rule::in(['male', 'female'])]];
    }
}
