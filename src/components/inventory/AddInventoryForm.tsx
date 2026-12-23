import { errorMessage } from '@/lib/errorMessage';
import { named } from '@/lib/names';
import { t } from 'i18next';

import { toDateValue } from '@/lib/dateRanges';
import React from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { useQuery } from '@tanstack/react-query';
import { CalendarIcon } from 'lucide-react';
import { format } from 'date-fns';
import { newRowId, saveRow } from '@/lib/outbox';
import { inventoryCategories } from '@/lib/referenceData';
import { toastSaved } from '@/lib/saveToast';
import { toast } from '@/hooks/use-toast';

import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  FormDescription,
} from '@/components/ui/form';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { Calendar } from '@/components/ui/calendar';

const formSchema = z.object({
  name: z.string().min(2, {
    error: () => t('inventory.name_must_be_at_least_2'),
  }),
  categoryId: z.string().uuid({
    error: () => t('inventory.please_select_a_category')
  }),
  // Zero is allowed: an item can be recorded before it is restocked.
  quantity: z.number().nonnegative({
    error: () => t('inventory.quantity_cant_be_negative'),
  }),
  unit: z.string().optional(),
  purchaseDate: z.date().optional(),
  purchasePrice: z.number().nonnegative().optional(),
  expiryDate: z.date().optional(),
  minimumStock: z.number().nonnegative().optional(),
  storageLocation: z.string().optional(),
  description: z.string().optional(),
});

type FormValues = z.infer<typeof formSchema>;

interface AddInventoryFormProps {
  farmId: string;
  onSuccess?: () => void;
  onCancel?: () => void;
  categories?: any[]; // Add this line to accept the categories prop
}

const AddInventoryForm: React.FC<AddInventoryFormProps> = ({ 
  farmId, 
  onSuccess, 
  onCancel,
  categories = [] // Add categories with a default empty array
}) => {
  // Only fetch categories if none were provided via props
  const { data: fetchedCategories = [] } = useQuery({ ...inventoryCategories, enabled: categories.length === 0 });

  // Use provided categories or fetched ones
  const availableCategories = categories.length > 0 ? categories : fetchedCategories;

  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      quantity: 1,
      description: '',
    },
  });

  const onSubmit = async (values: FormValues) => {
    try {
      const category = availableCategories.find((c: { id: string }) => c.id === values.categoryId);
      const result = await saveRow({
        table: 'inventory',
        op: 'insert',
        rowId: newRowId(),
        label: values.name,
        values: {
          farm_id: farmId,
          name: values.name,
          category_id: values.categoryId,
          quantity: values.quantity,
          unit: values.unit,
          purchase_date: values.purchaseDate ? toDateValue(values.purchaseDate) : null,
          purchase_price: values.purchasePrice,
          expiry_date: values.expiryDate ? toDateValue(values.expiryDate) : null,
          minimum_stock: values.minimumStock,
          storage_location: values.storageLocation,
          description: values.description,
        },
        view: { category: category ?? null },
      });
      if (result.status === 'failed') throw new Error(result.message);

      toastSaved(result, t('inventory.item_added_to_inventory'), t('inventory.the_item_has_been_added_to'));

      if (onSuccess) onSuccess();
    } catch (error: any) {
      console.error('Error adding inventory item:', error);
      toast({
        title: t('inventory.failed_to_add_item'),
        description: errorMessage(error, t('inventory.an_error_occurred')),
        variant: "destructive",
      });
    }
  };

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
        <FormField
          control={form.control}
          name="name"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('inventory.item_name')}</FormLabel>
              <FormControl>
                <Input placeholder={t('inventory.enter_item_name')} {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        <FormField
          control={form.control}
          name="categoryId"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('inventory.category')}</FormLabel>
              <Select 
                onValueChange={field.onChange} 
                defaultValue={field.value}
              >
                <FormControl>
                  <SelectTrigger>
                    <SelectValue placeholder={t('inventory.select_a_category')} />
                  </SelectTrigger>
                </FormControl>
                <SelectContent>
                  {availableCategories.map((category: any) => (
                    <SelectItem key={category.id} value={category.id}>
                      {named(category.name)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FormMessage />
            </FormItem>
          )}
        />

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <FormField
            control={form.control}
            name="quantity"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('inventory.quantity')}</FormLabel>
                <FormControl>
                  <Input 
                    type="number" 
                    placeholder={t('inventory.enter_quantity')} 
                    {...field}
                    onChange={(e) => {
                      const value = e.target.value === '' ? 0 : Number(e.target.value);
                      field.onChange(value);
                    }}
                    value={field.value === undefined ? '' : field.value}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="unit"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('inventory.unit_optional')}</FormLabel>
                <FormControl>
                  <Input placeholder={t('inventory.e_g_kg_liters_bags')} {...field} value={field.value || ''} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <FormField
            control={form.control}
            name="purchaseDate"
            render={({ field }) => (
              <FormItem className="flex flex-col">
                <FormLabel>{t('inventory.purchase_date_optional')}</FormLabel>
                <Popover>
                  <PopoverTrigger asChild>
                    <FormControl>
                      <Button
                        variant={"outline"}
                        className="ps-3 text-start font-normal"
                      >
                        {field.value ? (
                          format(field.value, "PPP")
                        ) : (
                          <span>{t('inventory.pick_a_date')}</span>
                        )}
                        <CalendarIcon className="ms-auto h-4 w-4 opacity-50" />
                      </Button>
                    </FormControl>
                  </PopoverTrigger>
                  <PopoverContent className="w-auto p-0" align="start">
                    <Calendar
                      mode="single"
                      selected={field.value || undefined}
                      onSelect={field.onChange}
                      initialFocus
                      disabled={(date) => date > new Date()}
                    />
                  </PopoverContent>
                </Popover>
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="purchasePrice"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('inventory.purchase_price_optional')}</FormLabel>
                <FormControl>
                  <Input 
                    type="number" 
                    placeholder={t('inventory.enter_price')} 
                    {...field}
                    onChange={(e) => {
                      const value = e.target.value === '' ? undefined : Number(e.target.value);
                      field.onChange(value);
                    }}
                    value={field.value === undefined ? '' : field.value}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <FormField
            control={form.control}
            name="expiryDate"
            render={({ field }) => (
              <FormItem className="flex flex-col">
                <FormLabel>{t('inventory.expiry_date_optional')}</FormLabel>
                <Popover>
                  <PopoverTrigger asChild>
                    <FormControl>
                      <Button
                        variant={"outline"}
                        className="ps-3 text-start font-normal"
                      >
                        {field.value ? (
                          format(field.value, "PPP")
                        ) : (
                          <span>{t('inventory.pick_a_date')}</span>
                        )}
                        <CalendarIcon className="ms-auto h-4 w-4 opacity-50" />
                      </Button>
                    </FormControl>
                  </PopoverTrigger>
                  <PopoverContent className="w-auto p-0" align="start">
                    <Calendar
                      mode="single"
                      selected={field.value || undefined}
                      onSelect={field.onChange}
                      initialFocus
                    />
                  </PopoverContent>
                </Popover>
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="minimumStock"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('inventory.minimum_stock_optional')}</FormLabel>
                <FormControl>
                  <Input 
                    type="number" 
                    placeholder={t('inventory.enter_minimum_stock_level')} 
                    {...field}
                    onChange={(e) => {
                      const value = e.target.value === '' ? undefined : Number(e.target.value);
                      field.onChange(value);
                    }}
                    value={field.value === undefined ? '' : field.value}
                  />
                </FormControl>
                <FormDescription>
                  {t('inventory.youll_be_alerted_when_inventory_falls')}
                </FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />
        </div>

        <FormField
          control={form.control}
          name="storageLocation"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('inventory.storage_location_optional')}</FormLabel>
              <FormControl>
                <Input placeholder={t('inventory.e_g_shed_1_warehouse_b')} {...field} value={field.value || ''} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        <FormField
          control={form.control}
          name="description"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('inventory.description_optional')}</FormLabel>
              <FormControl>
                <Textarea 
                  placeholder={t('inventory.add_any_additional_details')} 
                  {...field} 
                  value={field.value || ''}
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        <div className="flex justify-end gap-2">
          {onCancel && (
            <Button type="button" variant="outline" onClick={onCancel}>{t('inventory.cancel')}</Button>
          )}
          <Button type="submit">{t('inventory.add_to_inventory')}</Button>
        </div>
      </form>
    </Form>
  );
};

export default AddInventoryForm;
