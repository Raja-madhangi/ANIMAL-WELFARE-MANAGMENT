import React, { createContext, useContext, useState } from 'react';
import SaveAnimalModal from '../components/SaveAnimalModal';

const RescueContext = createContext({
  openRescueModal: () => {},
  closeRescueModal: () => {},
  isRescueModalOpen: false,
});

export const RescueProvider = ({ children }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [initialLocation, setInitialLocation] = useState(null);

  const openRescueModal = (prefill) => {
    if (prefill && typeof prefill.preventDefault !== 'function' && (prefill.location || prefill.coordinates)) {
      setInitialLocation(prefill);
    } else {
      setInitialLocation(null);
    }
    setIsOpen(true);
  };

  const closeRescueModal = () => {
    setIsOpen(false);
    setInitialLocation(null);
  };

  return (
    <RescueContext.Provider value={{ openRescueModal, closeRescueModal, isRescueModalOpen: isOpen }}>
      {children}
      <SaveAnimalModal isOpen={isOpen} onClose={closeRescueModal} initialLocation={initialLocation} />
    </RescueContext.Provider>
  );
};

export const useRescue = () => useContext(RescueContext);
