<?php

namespace App\Domains\Account;

use App\Domains\Auth\AccountCreator;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

/**
 * POST /api/accounts: name, address and password of the new account, confirmed with your own password.
 */
final class CreateAccountRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user() !== null;
    }

    protected function prepareForValidation(): void
    {
        // Signing in looks the address up in lower case.
        $email = $this->input('email');
        if (is_string($email)) {
            $this->merge(['email' => Str::lower(trim($email))]);
        }
    }

    /**
     * @return array<string, list<mixed>>
     */
    public function rules(): array
    {
        $rules = AccountCreator::rules();

        return [
            ...$rules,
            'email' => [...$rules['email'], Rule::unique('users', 'email')],
            'current_password' => ['required', 'string', 'current_password:web'],
        ];
    }
}
