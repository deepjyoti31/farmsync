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
import { supabase } from '@/integrations/supabase/client';
import { toast } from '@/hooks/use-toast';

import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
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
  livestockTypeId: z.string().uuid({
    error: () => t('livestock.please_select_a_livestock_type')
  }),
  breed: z.string().optional(),
  gender: z.enum(['male', 'female', 'unknown'], {
    error: () => t('livestock.please_select_a_gender'),
  }),
  status: z.enum(['active', 'sold', 'deceased'], {
    error: () => t('livestock.please_select_a_status'),
  }).default('active'),
  tagId: z.string().optional(),
  birthDate: z.date().optional(),
  acquisitionDate: z.date().optional(),
  acquisitionCost: z.number().optional(),
  notes: z.string().optional(),
});

type FormValues = z.infer<typeof formSchema>;

interface AddLivestockFormProps {
  farmId: string;
  onSuccess?: () => void;
  onCancel?: () => void;
}

const AddLivestockForm: React.FC<AddLivestockFormProps> = ({ farmId, onSuccess, onCancel }) => {
  // Query to get livestock types
  const { data: livestockTypes = [] } = useQuery({
    queryKey: ['livestockTypes'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('livestock_types')
        .select('*')
        .order('name');

      if (error) throw error;
      return data || [];
    },
  });

  const form = useForm<z.input<typeof formSchema>, unknown, FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      status: 'active',
      gender: 'unknown',
      notes: '',
    },
  });

  const onSubmit = async (values: FormValues) => {
    try {
      const { error } = await supabase
        .from('livestock')
        .insert({
          farm_id: farmId,
          livestock_type_id: values.livestockTypeId,
          breed: values.breed,
          gender: values.gender,
          status: values.status,
          tag_id: values.tagId,
          birth_date: values.birthDate ? toDateValue(values.birthDate) : null,
          acquisition_date: values.acquisitionDate 
            ? toDateValue(values.acquisitionDate) 
            : null,
          acquisition_cost: values.acquisitionCost,
          notes: values.notes,
        });

      if (error) throw error;

      toast({
        title: t('livestock.livestock_added_successfully'),
        description: t('livestock.the_livestock_has_been_added_to'),
      });

      if (onSuccess) onSuccess();
    } catch (error: any) {
      console.error('Error adding livestock:', error);
      toast({
        title: t('livestock.failed_to_add_livestock'),
        description: errorMessage(error, t('livestock.an_error_occurred')),
        variant: "destructive",
      });
    }
  };

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
        <FormField
          control={form.control}
          name="livestockTypeId"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('livestock.livestock_type')}</FormLabel>
              <Select 
                onValueChange={field.onChange} 
                defaultValue={field.value}
              >
                <FormControl>
                  <SelectTrigger>
                    <SelectValue placeholder={t('livestock.select_a_type')} />
                  </SelectTrigger>
                </FormControl>
                <SelectContent>
                  {livestockTypes.map((type: any) => (
                    <SelectItem key={type.id} value={type.id}>
                      {named(type.name)} {type.category ? `(${named(type.category)})` : ''}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FormMessage />
            </FormItem>
          )}
        />

        <FormField
          control={form.control}
          name="breed"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('livestock.breed_optional')}</FormLabel>
              <FormControl>
                <Input placeholder={t('livestock.enter_breed')} {...field} value={field.value || ''} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <FormField
            control={form.control}
            name="gender"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('livestock.gender')}</FormLabel>
                <Select 
                  onValueChange={field.onChange} 
                  defaultValue={field.value}
                >
                  <FormControl>
                    <SelectTrigger>
                      <SelectValue placeholder={t('livestock.select_gender')} />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent>
                    <SelectItem value="male">{t('livestock.male')}</SelectItem>
                    <SelectItem value="female">{t('livestock.female')}</SelectItem>
                    <SelectItem value="unknown">{t('livestock.unknown')}</SelectItem>
                  </SelectContent>
                </Select>
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="status"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('livestock.status')}</FormLabel>
                <Select 
                  onValueChange={field.onChange} 
                  defaultValue={field.value}
                >
                  <FormControl>
                    <SelectTrigger>
                      <SelectValue placeholder={t('livestock.select_status')} />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent>
                    <SelectItem value="active">{t('livestock.active')}</SelectItem>
                    <SelectItem value="sold">{t('livestock.sold')}</SelectItem>
                    <SelectItem value="deceased">{t('livestock.deceased')}</SelectItem>
                  </SelectContent>
                </Select>
                <FormMessage />
              </FormItem>
            )}
          />
        </div>

        <FormField
          control={form.control}
          name="tagId"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('livestock.tag_id_identification_optional')}</FormLabel>
              <FormControl>
                <Input placeholder={t('livestock.enter_tag_id')} {...field} value={field.value || ''} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <FormField
            control={form.control}
            name="birthDate"
            render={({ field }) => (
              <FormItem className="flex flex-col">
                <FormLabel>{t('livestock.birth_date_optional')}</FormLabel>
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
                          <span>{t('livestock.pick_a_date')}</span>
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
            name="acquisitionDate"
            render={({ field }) => (
              <FormItem className="flex flex-col">
                <FormLabel>{t('livestock.acquisition_date_optional')}</FormLabel>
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
                          <span>{t('livestock.pick_a_date')}</span>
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
        </div>

        <FormField
          control={form.control}
          name="acquisitionCost"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('livestock.acquisition_cost_optional')}</FormLabel>
              <FormControl>
                <Input 
                  type="number" 
                  placeholder={t('livestock.enter_cost')} 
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

        <FormField
          control={form.control}
          name="notes"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('livestock.notes_optional')}</FormLabel>
              <FormControl>
                <Textarea 
                  placeholder={t('livestock.add_any_additional_notes')} 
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
            <Button type="button" variant="outline" onClick={onCancel}>{t('livestock.cancel')}</Button>
          )}
          <Button type="submit">{t('livestock.add_livestock')}</Button>
        </div>
      </form>
    </Form>
  );
};

export default AddLivestockForm;
