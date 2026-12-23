import { errorMessage } from '@/lib/errorMessage';
import { t } from 'i18next';
import React, { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Loader2 } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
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
import { Field } from '@/types';
import { SOIL_TYPE_OPTIONS, areaUnitOptions, withCurrent } from '@/lib/fieldOptions';
import { updateByIdOrThrow } from '@/utils/deleteUtils';
import { toast } from '@/hooks/use-toast';
import { useQueryClient } from '@tanstack/react-query';

const fieldFormSchema = z.object({
  name: z.string().min(2, { error: () => t('fields.field_name_must_be_at_least') }),
  area: z.coerce.number<number>().positive({ error: () => t('fields.area_must_be_a_positive_number') }),
  areaUnit: z.string().default('acres'),
  // Optional when editing: a field saved without soil details must not gain
  // made-up ones ("Clay", pH 7) just because its name or area was changed.
  soilType: z.string().optional(),
  soilPH: z.union([
    z.literal(''),
    z.coerce.number<number>().min(0, { error: () => t('fields.soil_ph_must_be_at_least') }).max(14, { error: () => t('fields.soil_ph_must_be_at_most') }),
  ]).optional(),
});

type FieldFormData = z.infer<typeof fieldFormSchema>;

interface EditFieldFormProps {
  field: Field;
  onClose: () => void;
  onSuccess: () => void;
}

const EditFieldForm: React.FC<EditFieldFormProps> = ({ field, onClose, onSuccess }) => {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const queryClient = useQueryClient();
  // Values saved by older versions of the app stay selectable.
  const unitOptions = areaUnitOptions(null, field.areaUnit);
  const soilOptions = withCurrent(SOIL_TYPE_OPTIONS, field.soilType);

  const form = useForm<z.input<typeof fieldFormSchema>, unknown, FieldFormData>({
    resolver: zodResolver(fieldFormSchema),
    defaultValues: {
      name: field.name,
      area: field.area,
      areaUnit: field.areaUnit,
      soilType: field.soilType || undefined,
      soilPH: field.soilPH ?? '',
    },
  });

  const onSubmit = async (data: FieldFormData) => {
    try {
      setIsSubmitting(true);

      await updateByIdOrThrow('fields', field.id, {
          name: data.name,
          area: data.area,
          area_unit: data.areaUnit,
          soil_type: data.soilType || null,
          soil_ph: typeof data.soilPH === 'number' ? data.soilPH : null,
          updated_at: new Date().toISOString(),
        }, t('fields.this_field'));

      toast({
        title: t('fields.field_updated'),
        description: t('fields.the_field_has_been_updated_successfully', { name: data.name }),
      });

      // Invalidate queries to refetch the fields list
      queryClient.invalidateQueries({ queryKey: ['fields'] });

      onSuccess();
      onClose();
    } catch (error: any) {
      toast({
        title: t('fields.error'),
        description: errorMessage(error, t('fields.failed_to_update_the_field')),
        variant: 'destructive',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="p-6">
      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
          <FormField
            control={form.control}
            name="name"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('fields.field_name')}</FormLabel>
                <FormControl>
                  <Input placeholder={t('fields.field_name_2')} {...field} disabled={isSubmitting} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <div className="grid grid-cols-2 gap-4">
            <FormField
              control={form.control}
              name="area"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('fields.area')}</FormLabel>
                  <FormControl>
                    <Input
                      type="number"
                      step="0.01"
                      min="0.01"
                      placeholder={t('fields.area')}
                      {...field}
                      disabled={isSubmitting}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="areaUnit"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('fields.unit')}</FormLabel>
                  <Select
                    disabled={isSubmitting}
                    onValueChange={field.onChange}
                    defaultValue={field.value}
                  >
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder={t('fields.select_unit')} />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {unitOptions.map((u) => (
                        <SelectItem key={u.value} value={u.value}>{u.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <FormField
              control={form.control}
              name="soilType"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('fields.soil_type')}</FormLabel>
                  <Select
                    disabled={isSubmitting}
                    onValueChange={field.onChange}
                    defaultValue={field.value}
                  >
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder={t('fields.select_soil_type')} />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {soilOptions.map((o) => (
                        <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="soilPH"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('fields.soil_ph')}</FormLabel>
                  <FormControl>
                    <Input
                      type="number"
                      step="0.1"
                      min="0"
                      max="14"
                      {...field}
                      disabled={isSubmitting}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>

          <div className="flex justify-end gap-2 pt-4">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={isSubmitting}
            >
              {t('fields.cancel')}
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? (
                <>
                  <Loader2 className="me-2 h-4 w-4 animate-spin" />
                  {t('fields.saving')}
                </>
              ) : (
                t('fields.update_field')
              )}
            </Button>
          </div>
        </form>
      </Form>
    </div>
  );
};

export default EditFieldForm;
