import { errorMessage } from '@/lib/errorMessage';
import { t } from 'i18next';

import React, { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useWorkspaceFarms } from '@/hooks/useWorkspaceFarms';
import { Button } from '@/components/ui/button';
import { Loader2, Plus, ChevronDown } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, VisuallyHidden } from '@/components/ui/dialog';
import AddFarmForm from './AddFarmForm';
import { toast } from '@/hooks/use-toast';

interface FarmSelectorProps {
  selectedFarmId: string | null;
  /** Called with null when the workspace has no farms, so the page stops showing the previous workspace's farm. */
  onFarmChange: (farmId: string | null) => void;
  showAddButtonWhenEmpty?: boolean;
}

const FarmSelector: React.FC<FarmSelectorProps> = ({
  selectedFarmId,
  onFarmChange,
  showAddButtonWhenEmpty = true
}) => {
  const [isAddFarmOpen, setIsAddFarmOpen] = useState(false);
  const queryClient = useQueryClient();

  const { farms, isPending, isFetching, error } = useWorkspaceFarms();
  // Also "loading" while waiting for the workspaces, when the query has not started.
  const isLoading = isPending;

  // Keep the selection inside this workspace: pick the first farm when nothing
  // (or a farm of another workspace, or a deleted one) is selected, and clear
  // it when the workspace has no farms. A list saved on the device is good
  // enough to pick from while it refreshes, or when it cannot (no signal). Wait
  // for the refresh before clearing or replacing a selection, though: the farm
  // may be newer than the saved list.
  React.useEffect(() => {
    if (isPending) return;
    if (farms.length === 0 ? isFetching || error : isFetching && selectedFarmId) return;
    if (farms.some((farm) => farm.id === selectedFarmId)) return;
    const next = farms[0]?.id ?? null;
    if (next !== selectedFarmId) onFarmChange(next);
  }, [farms, selectedFarmId, onFarmChange, isPending, isFetching, error]);

  const handleAddFarm = () => {
    setIsAddFarmOpen(true);
  };

  const handleFarmAdded = () => {
    queryClient.invalidateQueries({ queryKey: ['farms'] });
    setIsAddFarmOpen(false);
  };

  const selectedFarm = farms.find(farm => farm.id === selectedFarmId);

  // Toast once per error, not on every render. With a saved list to show there
  // is nothing to report: the offline banner already says the data is not fresh.
  const nothingToShow = farms.length === 0;
  React.useEffect(() => {
    if (!error || !nothingToShow) return;
    toast({
      title: t('farms.error'),
      description: errorMessage(error, t('farms.failed_to_load_farms')),
      variant: 'destructive',
    });
  }, [error, nothingToShow]);

  return (
    <div className="flex items-center gap-2">
      {isLoading ? (
        <Button variant="outline" disabled>
          <Loader2 className="me-2 h-4 w-4 animate-spin" />
          {t('farms.loading_farms')}
        </Button>
      ) : farms.length === 0 ? (
        showAddButtonWhenEmpty ? (
          <Button onClick={handleAddFarm}>
            <Plus className="me-2 h-4 w-4" />
            {t('farms.add_your_first_farm')}
          </Button>
        ) : null
      ) : (
        <>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" className="min-w-[200px] justify-between">
                {selectedFarm ? selectedFarm.name : t('farms.select_a_farm')}
                <ChevronDown className="ms-2 h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              {farms.map((farm) => (
                <DropdownMenuItem
                  key={farm.id}
                  onClick={() => onFarmChange(farm.id)}
                >
                  {farm.name}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>

          <Button onClick={handleAddFarm} size="icon">
            <Plus className="h-4 w-4" />
          </Button>
        </>
      )}

      <Dialog open={isAddFarmOpen} onOpenChange={setIsAddFarmOpen}>
        <DialogContent className="p-0 max-w-4xl">
          <DialogHeader>
            <VisuallyHidden>
              <DialogTitle>{t('farms.add_new_farm')}</DialogTitle>
            </VisuallyHidden>
            <VisuallyHidden>
              <DialogDescription>
                {t('farms.form_to_add_a_new_farm')}
              </DialogDescription>
            </VisuallyHidden>
          </DialogHeader>
          <AddFarmForm
            onClose={() => setIsAddFarmOpen(false)}
            onSuccess={handleFarmAdded}
          />
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default FarmSelector;
