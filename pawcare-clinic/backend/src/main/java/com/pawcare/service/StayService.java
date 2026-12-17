package com.pawcare.service;

import com.pawcare.dto.CompleteStayRequest;
import com.pawcare.dto.CreateStayRequest;
import com.pawcare.dto.RescheduleStayRequest;
import com.pawcare.exception.ApiException;
import com.pawcare.model.KennelType;
import com.pawcare.model.RescheduleLog;
import com.pawcare.model.Stay;
import com.pawcare.model.StayStatus;
import com.pawcare.repository.RescheduleLogRepository;
import com.pawcare.repository.StayRepository;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.time.format.ResolverStyle;
import java.time.temporal.ChronoUnit;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class StayService {
  public static final int MAX_CAPACITY_PER_TYPE = 4;
  public static final int MAX_RESCHEDULE_COUNT = 2;
  public static final String LOYALTY_CODE_PAW10 = "PAW10";
  public static final int MAX_LOYALTY_DISCOUNT = 100000;

  private static final DateTimeFormatter STRICT_DATE_FORMATTER =
      DateTimeFormatter.ofPattern("uuuu-MM-dd").withResolverStyle(ResolverStyle.STRICT);

  private final StayRepository stayRepository;
  private final RescheduleLogRepository rescheduleLogRepository;
  private final String configuredToday;

  public StayService(
      StayRepository stayRepository,
      RescheduleLogRepository rescheduleLogRepository,
      @Value("${pawcare.today:2026-12-20}") String configuredToday) {
    this.stayRepository = stayRepository;
    this.rescheduleLogRepository = rescheduleLogRepository;
    this.configuredToday = configuredToday;
  }

  public LocalDate getToday() {
    return LocalDate.parse(configuredToday, STRICT_DATE_FORMATTER);
  }

  public LocalDate parseStrictDate(String rawDate, String fieldName) {
    if (rawDate == null || !rawDate.matches("^\\d{4}-\\d{2}-\\d{2}$")) {
      throw new ApiException(HttpStatus.BAD_REQUEST, fieldName + " must be a valid YYYY-MM-DD date");
    }
    try {
      return LocalDate.parse(rawDate, STRICT_DATE_FORMATTER);
    } catch (DateTimeParseException ex) {
      throw new ApiException(HttpStatus.BAD_REQUEST, fieldName + " is not a valid calendar date");
    }
  }

  public List<Stay> listStays(String statusFilter, String petNameFilter) {
    List<Stay> stays = stayRepository.findAllByOrderByIdAsc();
    if (statusFilter != null && !statusFilter.isBlank()) {
      StayStatus targetStatus;
      try {
        targetStatus = StayStatus.valueOf(statusFilter.trim());
      } catch (IllegalArgumentException ex) {
        throw new ApiException(HttpStatus.BAD_REQUEST, "Invalid status. Must be BOOKED, CANCELLED, or COMPLETED");
      }
      stays = stays.stream().filter(stay -> stay.getStatus() == targetStatus).toList();
    }
    if (petNameFilter != null && !petNameFilter.trim().isEmpty()) {
      String query = petNameFilter.trim().toLowerCase(Locale.ROOT);
      stays = stays.stream()
          .filter(stay -> stay.getPetName() != null
              && stay.getPetName().toLowerCase(Locale.ROOT).contains(query))
          .toList();
    }
    return stays;
  }

  @Transactional
  public Stay cancelStay(Long stayId) {
    Stay stay = stayRepository.findById(stayId)
        .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Stay not found"));
    if (stay.getStatus() != StayStatus.BOOKED) {
      throw new ApiException(HttpStatus.CONFLICT, "Only BOOKED stays can be cancelled");
    }
    stay.setStatus(StayStatus.CANCELLED);
    return stayRepository.save(stay);
  }

  private int calculateRescheduleFee(int totalPrice, long daysBefore) {
    if (daysBefore >= 3) {
      return 0;
    }
    int ratePercent = (daysBefore == 0) ? 30 : 15;
    return BigDecimal.valueOf(totalPrice)
        .multiply(BigDecimal.valueOf(ratePercent))
        .divide(BigDecimal.valueOf(100), 0, RoundingMode.HALF_UP)
        .intValueExact();
  }

  @Transactional
  public Map<String, Object> rescheduleStay(Long stayId, RescheduleStayRequest request) {
    Stay stay = stayRepository.findById(stayId)
        .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Stay not found"));
    if (stay.getStatus() != StayStatus.BOOKED) {
      throw new ApiException(HttpStatus.CONFLICT, "Only BOOKED stays can be rescheduled");
    }

    String rawNewDate = (request == null) ? null : request.getNewDate();
    LocalDate newDate = parseStrictDate(rawNewDate, "newDate");
    LocalDate today = getToday();
    if (newDate.isBefore(today)) {
      throw new ApiException(HttpStatus.BAD_REQUEST, "Cannot reschedule to a date before today");
    }
    if (newDate.equals(stay.getCheckInDate())) {
      throw new ApiException(HttpStatus.BAD_REQUEST, "newDate must differ from current checkInDate");
    }

    if (stay.getRescheduleCount() >= MAX_RESCHEDULE_COUNT) {
      throw new ApiException(HttpStatus.CONFLICT, "Maximum reschedule limit (2) reached");
    }

    LocalDate oldDate = stay.getCheckInDate();
    long daysBefore = ChronoUnit.DAYS.between(today, oldDate);
    if (daysBefore < 0) {
      throw new ApiException(HttpStatus.CONFLICT, "Cannot reschedule a stay whose check-in date has passed");
    }

    long usedCapacity = stayRepository.countByCheckInDateAndKennelTypeAndStatus(
        newDate, stay.getKennelType(), StayStatus.BOOKED);
    if (usedCapacity >= MAX_CAPACITY_PER_TYPE) {
      throw new ApiException(HttpStatus.CONFLICT, "No available kennels of this type on the new date");
    }

    int fee = calculateRescheduleFee(stay.getTotalPrice(), daysBefore);
    stay.setCheckInDate(newDate);
    stay.setRescheduleCount(stay.getRescheduleCount() + 1);
    stay.setTotalFee(stay.getTotalFee() + fee);
    Stay savedStay = stayRepository.save(stay);

    RescheduleLog log = new RescheduleLog();
    log.setStayId(stayId);
    log.setOldDate(oldDate);
    log.setNewDate(newDate);
    log.setDaysBefore((int) daysBefore);
    log.setFee(fee);
    log.setCreatedAt(today);
    rescheduleLogRepository.save(log);

    List<RescheduleLog> history = rescheduleLogRepository.findByStayIdOrderByIdAsc(stayId);
    return Map.of("stay", savedStay, "fee", fee, "history", history);
  }

  public List<RescheduleLog> getRescheduleHistory(Long stayId) {
    if (!stayRepository.existsById(stayId)) {
      throw new ApiException(HttpStatus.NOT_FOUND, "Stay not found");
    }
    return rescheduleLogRepository.findByStayIdOrderByIdAsc(stayId);
  }

  @Transactional
  public Stay completeStay(Long stayId, CompleteStayRequest request) {
    Stay stay = stayRepository.findById(stayId)
        .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Stay not found"));
    if (stay.getStatus() != StayStatus.BOOKED) {
      throw new ApiException(HttpStatus.CONFLICT, "Only BOOKED stays can be completed");
    }

    LocalDate today = getToday();
    if (stay.getCheckInDate().isAfter(today)) {
      throw new ApiException(HttpStatus.CONFLICT, "Cannot complete a stay before its check-in date");
    }

    int discount = 0;
    String rawCode = (request == null) ? null : request.getLoyaltyCode();
    if (rawCode != null && !rawCode.trim().isEmpty()) {
      String code = rawCode.trim();
      if (!LOYALTY_CODE_PAW10.equals(code)) {
        throw new ApiException(HttpStatus.BAD_REQUEST, "Invalid loyaltyCode");
      }
      if (stay.getNights() < 2) {
        throw new ApiException(HttpStatus.BAD_REQUEST, "PAW10 requires at least 2 nights");
      }
      int rawDiscount = BigDecimal.valueOf(stay.getTotalPrice())
          .multiply(BigDecimal.valueOf(10))
          .divide(BigDecimal.valueOf(100), 0, RoundingMode.HALF_UP)
          .intValueExact();
      discount = Math.min(rawDiscount, MAX_LOYALTY_DISCOUNT);
    }

    int finalAmount = stay.getTotalPrice() + stay.getTotalFee() - discount;
    stay.setDiscount(discount);
    stay.setFinalAmount(finalAmount);
    stay.setStatus(StayStatus.COMPLETED);
    stay.setCompletedDate(today);
    return stayRepository.save(stay);
  }

  public Map<String, Object> getDailyReport(String rawDate) {
    LocalDate targetDate = parseStrictDate(rawDate, "date");

    long smallBooked = stayRepository.countByCheckInDateAndKennelTypeAndStatus(
        targetDate, KennelType.SMALL, StayStatus.BOOKED);
    long largeBooked = stayRepository.countByCheckInDateAndKennelTypeAndStatus(
        targetDate, KennelType.LARGE, StayStatus.BOOKED);

    Map<String, Object> smallCapacity = new LinkedHashMap<>();
    smallCapacity.put("booked", smallBooked);
    smallCapacity.put("available", Math.max(0, MAX_CAPACITY_PER_TYPE - smallBooked));

    Map<String, Object> largeCapacity = new LinkedHashMap<>();
    largeCapacity.put("booked", largeBooked);
    largeCapacity.put("available", Math.max(0, MAX_CAPACITY_PER_TYPE - largeBooked));

    Map<String, Object> capacity = new LinkedHashMap<>();
    capacity.put("maxPerType", MAX_CAPACITY_PER_TYPE);
    capacity.put("small", smallCapacity);
    capacity.put("large", largeCapacity);

    List<Stay> completedStays = stayRepository.findByCompletedDateAndStatus(targetDate, StayStatus.COMPLETED);
    int totalPrice = completedStays.stream().mapToInt(Stay::getTotalPrice).sum();
    int totalFee = completedStays.stream().mapToInt(Stay::getTotalFee).sum();
    int totalDiscount = completedStays.stream().mapToInt(Stay::getDiscount).sum();
    int totalFinalAmount = completedStays.stream().mapToInt(Stay::getFinalAmount).sum();

    Map<String, Object> revenue = new LinkedHashMap<>();
    revenue.put("completedCount", completedStays.size());
    revenue.put("totalPrice", totalPrice);
    revenue.put("totalFee", totalFee);
    revenue.put("totalDiscount", totalDiscount);
    revenue.put("totalFinalAmount", totalFinalAmount);

    Map<String, Object> report = new LinkedHashMap<>();
    report.put("date", targetDate.toString());
    report.put("capacity", capacity);
    report.put("revenue", revenue);
    return report;
  }

  public Stay createStay(CreateStayRequest request) {
    if (request == null || request.getPetName() == null || request.getPetName().isBlank()
        || request.getOwnerName() == null || request.getOwnerName().isBlank()) {
      throw new ApiException(HttpStatus.BAD_REQUEST, "petName and ownerName are required");
    }
    KennelType kennelType;
    try {
      kennelType = KennelType.valueOf(request.getKennelType());
    } catch (Exception ex) {
      throw new ApiException(HttpStatus.BAD_REQUEST, "kennelType must be SMALL or LARGE");
    }
    LocalDate checkInDate = parseStrictDate(request.getCheckInDate(), "checkInDate");
    if (checkInDate.isBefore(getToday())) {
      throw new ApiException(HttpStatus.BAD_REQUEST, "Cannot book a date in the past");
    }
    if (request.getNights() == null || request.getNights() < 1 || request.getNights() > 30) {
      throw new ApiException(HttpStatus.BAD_REQUEST, "nights must be between 1 and 30");
    }
    long usedCapacity = stayRepository.countByCheckInDateAndKennelTypeAndStatus(
        checkInDate, kennelType, StayStatus.BOOKED);
    if (usedCapacity >= MAX_CAPACITY_PER_TYPE) {
      throw new ApiException(HttpStatus.CONFLICT, "No available kennels for this date");
    }

    Stay stay = new Stay();
    stay.setPetName(request.getPetName().trim());
    stay.setOwnerName(request.getOwnerName().trim());
    stay.setKennelType(kennelType);
    stay.setCheckInDate(checkInDate);
    stay.setNights(request.getNights());
    stay.setTotalPrice(kennelType.getPricePerNight() * request.getNights());
    stay.setStatus(StayStatus.BOOKED);
    return stayRepository.save(stay);
  }
}
