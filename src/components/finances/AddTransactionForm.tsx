import { named } from '@/lib/names';
import { t } from 'i18next';

import { toDateValue } from '@/lib/dateRanges';
import React, { useState, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import PlantingPicker from '@/components/crops/PlantingPicker';
import { usePlantings } from '@/hooks/usePlantings';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { newRowId, saveRow } from '@/lib/outbox';
import { financialCategories } from '@/lib/referenceData';
import { toastSaved } from '@/lib/saveToast';
import { Calendar } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { CalendarIcon } from 'lucide-react';
import { format } from 'date-fns';
import { cn } from '@/lib/utils';
import { Textarea } from '@/components/ui/textarea';

interface AddTransactionFormProps {
  farmId: string | null;
  onSuccess: () => void;
  onCancel: () => void;
}

const transactionSchema = z.object({
  category_id: z.string().min(1, { error: () => t('money.category_is_required') }),
  transaction_date: z.date(),
  amount: z.number().positive({ error: () => t('money.amount_must_be_greater_than_0') }),
  description: z.string().optional(),
  payment_method: z.string().optional(),
  reference_number: z.string().optional(),
});

type TransactionFormValues = z.infer<typeof transactionSchema>;

const AddTransactionForm: React.FC<AddTransactionFormProps> = ({ farmId, onSuccess, onCancel }) => {
  const { toast } = useToast();
  const [transactionDate, setTransactionDate] = useState<Date>(new Date());
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [selectedCategoryType, setSelectedCategoryType] = useState<'income' | 'expense'>('expense');
  
  const { data: categories = [] } = useQuery(financialCategories);
  const { t } = useTranslation();
  const { plantings } = usePlantings(farmId);
  const [plantingId, setPlantingId] = useState<string | null>(null);

  const { register, handleSubmit, setValue, watch, formState: { errors } } = useForm<TransactionFormValues>({
    resolver: zodResolver(transactionSchema),
    defaultValues: {
      transaction_date: new Date(),
      amount: undefined,
    }
  });

  const selectedCategoryId = watch('category_id');
  
  useEffect(() => {
    if (selectedCategoryId) {
      const category = categories.find(cat => cat.id === selectedCategoryId);
      if (category) {
        setSelectedCategoryType(category.type === 'income' ? 'income' : 'expense');
      }
    }
  }, [selectedCategoryId, categories]);

  // Switching between income and expense clears a category of the other kind,
  // which would otherwise be saved while the list no longer shows it.
  const chooseType = (type: 'income' | 'expense') => {
    setSelectedCategoryType(type);
    const current = categories.find((cat) => cat.id === selectedCategoryId);
    if (current && current.type !== type) setValue('category_id', '');
  };

  const onSubmit = async (data: TransactionFormValues) => {
    if (!farmId) return;
    const category = categories.find((cat) => cat.id === data.category_id);
    
    setIsSubmitting(true);
    
    try {
      const type = category?.type === 'income' || category?.type === 'expense' ? category.type : selectedCategoryType;
      const result = await saveRow({
        table: 'financial_transactions',
        op: 'insert',
        rowId: newRowId(),
        label: data.description || category?.name || type,
        values: {
          farm_id: farmId,
          category_id: data.category_id,
          type,
          transaction_date: toDateValue(data.transaction_date),
          amount: data.amount,
          description: data.description || null,
          payment_method: data.payment_method || null,
          reference_number: data.reference_number || null,
          field_crop_id: plantingId,
        },
        view: { category: category ? { name: category.name, type: category.type } : null },
      });
      if (result.status === 'failed') throw new Error(result.message);

      toastSaved(result, t('money.transaction_added'), t('money.the_transaction_has_been_recorded_successfully'));

      onSuccess();
    } catch (error) {
      console.error('Error adding transaction:', error);
      toast({
        title: t('money.error'),
        description: t('money.failed_to_add_transaction_please_try'),
        variant: "destructive",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <DialogContent className="sm:max-w-[550px]">
      <DialogHeader>
        <DialogTitle>{t('money.add_new_transaction')}</DialogTitle>
      </DialogHeader>
      
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="transaction_type">{t('money.transaction_type')}</Label>
          <div className="flex gap-3">
            <Button
              type="button"
              variant={selectedCategoryType === 'expense' ? 'default' : 'outline'}
              onClick={() => chooseType('expense')}
              className="flex-1"
            >
              {t('money.expense')}
            </Button>
            <Button
              type="button"
              variant={selectedCategoryType === 'income' ? 'default' : 'outline'}
              onClick={() => chooseType('income')}
              className="flex-1"
            >
              {t('money.income')}
            </Button>
          </div>
        </div>
        
        <div className="space-y-2">
          <Label htmlFor="category">{t('money.category')}</Label>
          <Select value={selectedCategoryId || ''} onValueChange={(value) => setValue('category_id', value, { shouldValidate: true })} required>
            <SelectTrigger>
              <SelectValue placeholder={t('money.select_category')} />
            </SelectTrigger>
            <SelectContent>
              {categories
                .filter(category => category.type === selectedCategoryType)
                .map((category) => (
                  <SelectItem key={category.id} value={category.id}>{named(category.name)}</SelectItem>
                ))
              }
            </SelectContent>
          </Select>
          {errors.category_id && (
            <p className="text-sm text-destructive">{errors.category_id.message}</p>
          )}
        </div>
        
        <div className="space-y-2">
          <Label htmlFor="transaction_date">{t('money.date')}</Label>
          <Popover>
            <PopoverTrigger asChild>
              <Button
                variant="outline"
                className={cn(
                  "w-full justify-start text-start font-normal",
                  !transactionDate && "text-muted-foreground"
                )}
              >
                <CalendarIcon className="me-2 h-4 w-4" />
                {transactionDate ? format(transactionDate, "PPP") : t('money.select_date')}
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-auto p-0">
              <Calendar
                mode="single"
                selected={transactionDate}
                onSelect={(date) => {
                  // Clicking the selected day again deselects it; keep the date instead.
                  if (!date) return;
                  setTransactionDate(date);
                  setValue("transaction_date", date);
                }}
                initialFocus
              />
            </PopoverContent>
          </Popover>
        </div>
        
        <div className="space-y-2">
          <Label htmlFor="amount">{t('money.amount')}</Label>
          <Input
            id="amount"
            placeholder="0.00"
            type="number"
            step="0.01"
            onChange={(e) => setValue('amount', e.target.value === '' ? undefined : parseFloat(e.target.value), { shouldValidate: true })}
            required
          />
          {errors.amount && (
            <p className="text-sm text-destructive">{errors.amount.message}</p>
          )}
        </div>
        
        <div className="space-y-2">
          <Label htmlFor="description">{t('money.description')}</Label>
          <Textarea
            id="description"
            placeholder={t('money.what_is_this_transaction_for')}
            {...register("description")}
          />
        </div>
        
        {plantings.length > 0 && (
          <div className="space-y-2">
            <Label htmlFor="planting">{t('profit.belongs_to')}</Label>
            <PlantingPicker id="planting" plantings={plantings} value={plantingId} onChange={setPlantingId} />
          </div>
        )}

        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label htmlFor="payment_method">{t('money.payment_method')}</Label>
            <Select onValueChange={(value) => setValue('payment_method', value)}>
              <SelectTrigger>
                <SelectValue placeholder={t('money.select_method')} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="cash">{t('money.cash')}</SelectItem>
                <SelectItem value="bank_transfer">{t('money.bank_transfer')}</SelectItem>
                <SelectItem value="upi">{t('money.upi')}</SelectItem>
                <SelectItem value="cheque">{t('money.cheque')}</SelectItem>
                <SelectItem value="credit_card">{t('money.credit_card')}</SelectItem>
                <SelectItem value="other">{t('money.other')}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          
          <div className="space-y-2">
            <Label htmlFor="reference_number">{t('money.reference_number')}</Label>
            <Input
              id="reference_number"
              placeholder={t('money.receipt_or_invoice_number')}
              {...register("reference_number")}
            />
          </div>
        </div>
        
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onCancel}>
            {t('money.cancel')}
          </Button>
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? t('money.saving') : t('money.save_transaction')}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
};

export default AddTransactionForm;
