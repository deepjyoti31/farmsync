import { t } from 'i18next';

import { toDateValue } from '@/lib/dateRanges';
import React from 'react';
import { z } from 'zod';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/integrations/supabase/client';
import { useQueryClient } from '@tanstack/react-query';
import { Equipment } from '@/types';

const equipmentSchema = z.object({
  name: z.string().min(2, { error: () => t('equipment.equipment_name_is_required') }),
  equipment_type: z.string().min(1, { error: () => t('equipment.equipment_type_is_required') }),
  manufacturer: z.string().optional(),
  model: z.string().optional(),
  purchase_date: z.string().optional(),
  purchase_price: z.coerce.number<number>().optional(),
  status: z.enum(['operational', 'needs maintenance', 'in repair', 'inactive']),
  last_maintenance_date: z.string().optional(),
  next_maintenance_date: z.string().optional(),
  notes: z.string().optional(),
  farm_id: z.string().min(1, { error: () => t('equipment.farm_is_required') }),
});

type EquipmentFormValues = z.infer<typeof equipmentSchema>;

interface AddEquipmentFormProps {
  farmId: string | null;
  onSuccess: () => void;
  onCancel: () => void;
}

const AddEquipmentForm: React.FC<AddEquipmentFormProps> = ({ farmId, onSuccess, onCancel }) => {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  
  const defaultValues: Partial<EquipmentFormValues> = {
    status: 'operational',
    farm_id: farmId || '',
    purchase_date: toDateValue(new Date()),
  };

  const form = useForm<EquipmentFormValues>({
    resolver: zodResolver(equipmentSchema),
    defaultValues,
  });

  const onSubmit = async (data: EquipmentFormValues) => {
    try {
      // Insert equipment into Supabase
      const { data: newEquipment, error } = await supabase
        .from('equipment')
        .insert({
          name: data.name,
          equipment_type: data.equipment_type,
          manufacturer: data.manufacturer || '',
          model: data.model || '',
          purchase_date: data.purchase_date || null,
          purchase_price: data.purchase_price || null,
          status: data.status,
          last_maintenance_date: data.last_maintenance_date || null,
          next_maintenance_date: data.next_maintenance_date || null,
          notes: data.notes || '',
          farm_id: data.farm_id,
        })
        .select()
        .single();

      if (error) {
        throw error;
      }
      
      // Invalidate equipment queries to trigger a refetch
      queryClient.invalidateQueries({ queryKey: ['equipment'] });
      
      toast({
        title: t('equipment.equipment_added_successfully'),
        description: t('equipment.has_been_added_to_your_equipment', { name: data.name }),
      });

      onSuccess();
    } catch (error) {
      console.error('Error adding equipment:', error);
      toast({
        title: t('equipment.failed_to_add_equipment'),
        description: t('equipment.there_was_an_error_adding_your'),
        variant: 'destructive',
      });
    }
  };

  return (
    <DialogContent className="sm:max-w-[525px]">
      <DialogHeader>
        <DialogTitle>{t('equipment.add_new_equipment')}</DialogTitle>
        <DialogDescription>
          {t('equipment.add_details_about_your_farm_equipment')}
        </DialogDescription>
      </DialogHeader>

      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
          <FormField
            control={form.control}
            name="name"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('equipment.equipment_name')}</FormLabel>
                <FormControl>
                  <Input placeholder={t('equipment.tractor_sprayer_etc')} {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <div className="grid grid-cols-2 gap-4">
            <FormField
              control={form.control}
              name="equipment_type"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('equipment.equipment_type')}</FormLabel>
                  <Select onValueChange={field.onChange} defaultValue={field.value}>
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder={t('equipment.select_type')} />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="tractor">{t('equipment.tractor')}</SelectItem>
                      <SelectItem value="harvester">{t('equipment.harvester')}</SelectItem>
                      <SelectItem value="irrigation">{t('equipment.irrigation_equipment')}</SelectItem>
                      <SelectItem value="sprayer">{t('equipment.sprayer')}</SelectItem>
                      <SelectItem value="plow">{t('equipment.plow')}</SelectItem>
                      <SelectItem value="planter">{t('equipment.planter')}</SelectItem>
                      <SelectItem value="tool">{t('equipment.hand_tool')}</SelectItem>
                      <SelectItem value="other">{t('equipment.other')}</SelectItem>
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
                  <FormLabel>{t('equipment.status')}</FormLabel>
                  <Select onValueChange={field.onChange} defaultValue={field.value}>
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder={t('equipment.select_status')} />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="operational">{t('equipment.operational')}</SelectItem>
                      <SelectItem value="needs maintenance">{t('equipment.needs_maintenance')}</SelectItem>
                      <SelectItem value="in repair">{t('equipment.in_repair')}</SelectItem>
                      <SelectItem value="inactive">{t('equipment.inactive')}</SelectItem>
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
              name="manufacturer"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('equipment.manufacturer')}</FormLabel>
                  <FormControl>
                    <Input placeholder={t('equipment.manufacturer')} {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="model"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('equipment.model')}</FormLabel>
                  <FormControl>
                    <Input placeholder={t('equipment.model_number')} {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <FormField
              control={form.control}
              name="purchase_date"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('equipment.purchase_date')}</FormLabel>
                  <FormControl>
                    <Input type="date" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="purchase_price"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('equipment.purchase_price')}</FormLabel>
                  <FormControl>
                    <Input type="number" placeholder="0.00" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <FormField
              control={form.control}
              name="last_maintenance_date"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('equipment.last_maintenance_date')}</FormLabel>
                  <FormControl>
                    <Input type="date" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="next_maintenance_date"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('equipment.next_maintenance_date')}</FormLabel>
                  <FormControl>
                    <Input type="date" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>

          <FormField
            control={form.control}
            name="notes"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('equipment.notes')}</FormLabel>
                <FormControl>
                  <Textarea placeholder={t('equipment.additional_information_about_this_equipment')} {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onCancel}>
              {t('equipment.cancel')}
            </Button>
            <Button type="submit">{t('equipment.add_equipment')}</Button>
          </DialogFooter>
        </form>
      </Form>
    </DialogContent>
  );
};

export default AddEquipmentForm;
