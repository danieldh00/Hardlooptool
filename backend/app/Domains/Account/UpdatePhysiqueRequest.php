<?php

namespace App\Domains\Account;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Height, inseam, year of birth and weight of the signed-in user. All of them are always sent; null clears a field.
 */
final class UpdatePhysiqueRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user() !== null;
    }

    /**
     * @return array<string, list<string>>
     */
    public function rules(): array
    {
        $youngest = (int) now()->format('Y') - 5;

        return [
            'heightCm' => ['present', 'nullable', 'integer', 'between:120,220'],
            'inseamCm' => ['present', 'nullable', 'integer', 'between:50,115'],
            'birthYear' => ['present', 'nullable', 'integer', "between:1920,{$youngest}"],
            'weightKg' => ['present', 'nullable', 'integer', 'between:30,250'],
        ];
    }

    public function amount(string $key): ?int
    {
        return $this->filled($key) ? $this->integer($key) : null;
    }
}
